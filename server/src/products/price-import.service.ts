import {
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Product } from './entities/product.entity';

export type PriceImportStatus = 'ready' | 'not_found' | 'error';

export interface PriceImportRow {
  line: number;
  sku: string;
  name: string | null;
  productId: string | null;
  currentPrice: number | null;
  price: number | null;
  stock: number | null;
  status: PriceImportStatus;
  message: string | null;
}

export interface PriceImportPreview {
  summary: {
    total: number;
    ready: number;
    notFound: number;
    errors: number;
  };
  rows: PriceImportRow[];
}

const HEADER_ALIASES: Record<'sku' | 'price' | 'stock', string[]> = {
  sku: ['sku', 'артикул', 'код', 'code'],
  price: [
    'price',
    'ціна',
    'гуртова ціна',
    'гуртова_ціна',
    'ціна_гурт',
    'wholesale',
    'wholesale_price',
    'wholesale price',
  ],
  stock: ['stock', 'кількість', 'залишок', 'qty', 'quantity'],
};

/**
 * Імпорт гуртових цін постачальника з CSV.
 *
 * Постачальник вивантажує прайс зі своєї облікової системи, зіставляє
 * рядки за артикулом (sku) і оновлює ціни та залишки пакетно. Роздрібні
 * ціни при цьому не змінюються — їх формує націнка магазину дропшипера,
 * тому імпорт не може «зламати» чужий маржинальний розрахунок.
 */
@Injectable()
export class PriceImportService {
  private readonly logger = new Logger(PriceImportService.name);

  constructor(
    @InjectRepository(Product)
    private readonly productsRepository: Repository<Product>,
    private readonly dataSource: DataSource,
  ) {}

  async preview(supplierId: string, csv: string): Promise<PriceImportPreview> {
    const parsed = this.parse(csv);

    const products = await this.productsRepository.find({
      where: { supplierId },
      select: {
        id: true,
        sku: true,
        name: true,
        wholesalePrice: true,
        stock: true,
        isActive: true,
      },
    });

    const bySku = new Map<string, Product>();

    for (const product of products) {
      if (product.sku?.trim()) {
        bySku.set(product.sku.trim().toLowerCase(), product);
      }
    }

    const usage = new Map<string, number>();

    for (const row of parsed.rows) {
      if (row.sku) {
        const key = row.sku.toLowerCase();
        usage.set(key, (usage.get(key) ?? 0) + 1);
      }
    }

    const rows: PriceImportRow[] = parsed.rows.map((row) => {
      const key = row.sku.toLowerCase();
      const duplicate = row.sku && (usage.get(key) ?? 0) > 1;
      const product = row.sku ? bySku.get(key) : undefined;

      if (row.error) {
        return this.row(row, 'error', row.error);
      }

      if (duplicate) {
        return this.row(row, 'error', 'Дублікат SKU у файлі');
      }

      if (!product) {
        return this.row(row, 'not_found', 'Товар із таким SKU не знайдено');
      }

      if (!product.isActive) {
        return this.row(row, 'error', 'Товар знято з продажу');
      }

      return {
        ...this.row(row, 'ready', null),
        productId: product.id,
        name: product.name,
        currentPrice: Number(product.wholesalePrice),
      };
    });

    return {
      summary: {
        total: rows.length,
        ready: rows.filter((row) => row.status === 'ready').length,
        notFound: rows.filter((row) => row.status === 'not_found').length,
        errors: rows.filter((row) => row.status === 'error').length,
      },
      rows,
    };
  }

  async apply(
    supplierId: string,
    csv: string,
  ): Promise<{ updated: number; skipped: number; preview: PriceImportPreview }> {
    const preview = await this.preview(supplierId, csv);
    const ready = preview.rows.filter(
      (row) => row.status === 'ready' && row.productId && row.price !== null,
    );

    if (ready.length === 0) {
      throw new BadRequestException(
        'Немає рядків для оновлення. Перевірте формат файлу та артикули.',
      );
    }

    await this.dataSource.transaction(async (manager) => {
      for (const row of ready) {
        await manager.update(
          Product,
          { id: row.productId as string, supplierId },
          {
            wholesalePrice: row.price as number,
            ...(row.stock !== null ? { stock: row.stock } : {}),
          },
        );
      }
    });

    this.logger.log(
      `Price import: supplier ${supplierId.slice(0, 8)} updated ${ready.length} products`,
    );

    return {
      updated: ready.length,
      skipped: preview.summary.total - ready.length,
      preview,
    };
  }

  private row(
    parsed: { line: number; sku: string; price: number | null; stock: number | null },
    status: PriceImportStatus,
    message: string | null,
  ): PriceImportRow {
    return {
      line: parsed.line,
      sku: parsed.sku,
      name: null,
      productId: null,
      currentPrice: null,
      price: parsed.price,
      stock: parsed.stock,
      status,
      message,
    };
  }

  private parse(csv: string): {
    rows: Array<{
      line: number;
      sku: string;
      price: number | null;
      stock: number | null;
      error: string | null;
    }>;
  } {
    const text = String(csv ?? '')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .trim();

    if (!text) {
      throw new BadRequestException('Файл порожній');
    }

    const lines = text.split('\n').filter((line) => line.trim().length > 0);

    if (lines.length < 2) {
      throw new BadRequestException(
        'У файлі немає даних: потрібен заголовок і хоча б один рядок',
      );
    }

    const delimiter = this.detectDelimiter(lines[0]);
    const header = this.parseLine(lines[0], delimiter).map((cell) =>
      cell.trim().toLowerCase(),
    );

    const columns = {
      sku: this.findColumn(header, HEADER_ALIASES.sku),
      price: this.findColumn(header, HEADER_ALIASES.price),
      stock: this.findColumn(header, HEADER_ALIASES.stock),
    };

    if (columns.sku === -1 || columns.price === -1) {
      throw new BadRequestException(
        'CSV має містити заголовки sku (артикул) і price (ціна)',
      );
    }

    const rows: Array<{
      line: number;
      sku: string;
      price: number | null;
      stock: number | null;
      error: string | null;
    }> = [];

    for (let index = 1; index < lines.length; index += 1) {
      const cells = this.parseLine(lines[index], delimiter);
      const line = index + 1;
      const sku = (cells[columns.sku] ?? '').trim();
      const rawPrice = (cells[columns.price] ?? '').trim();
      const rawStock =
        columns.stock === -1 ? '' : (cells[columns.stock] ?? '').trim();

      const price = this.parseNumber(rawPrice);
      const stock = rawStock || rawStock === '0' ? this.parseNumber(rawStock) : null;

      let error: string | null = null;

      if (!sku) {
        error = 'Порожній SKU';
      } else if (price === null || price <= 0) {
        error = 'Ціна має бути додатним числом';
      } else if (stock !== null && (!Number.isInteger(stock) || stock < 0)) {
        error = 'Кількість має бути цілим числом ≥ 0';
      }

      rows.push({
        line,
        sku,
        price,
        stock,
        error,
      });
    }

    return { rows };
  }

  private detectDelimiter(headerLine: string): string {
    const candidates = [';', ',', '\t'];
    let best = ',';
    let bestCount = -1;

    for (const candidate of candidates) {
      const count = headerLine.split(candidate).length - 1;

      if (count > bestCount) {
        best = candidate;
        bestCount = count;
      }
    }

    return best;
  }

  private parseLine(line: string, delimiter: string): string[] {
    const cells: string[] = [];
    let current = '';
    let quoted = false;

    for (let index = 0; index < line.length; index += 1) {
      const char = line[index];

      if (char === '"') {
        if (quoted && line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          quoted = !quoted;
        }
      } else if (char === delimiter && !quoted) {
        cells.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }

    cells.push(current.trim());

    return cells;
  }

  private findColumn(header: string[], aliases: string[]): number {
    for (let index = 0; index < header.length; index += 1) {
      if (aliases.includes(header[index])) {
        return index;
      }
    }

    return -1;
  }

  private parseNumber(value: string): number | null {
    const cleaned = value
      .replace(/\s/g, '')
      .replace(/грн\.?/gi, '')
      .replace(/₴/g, '')
      .replace(/,/g, '.');

    if (!cleaned) {
      return null;
    }

    const parsed = Number(cleaned);

    return Number.isFinite(parsed) ? parsed : null;
  }
}
