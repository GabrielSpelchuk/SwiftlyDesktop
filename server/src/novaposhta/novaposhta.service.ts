import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Like, Repository } from 'typeorm';
import { NovaPoshtaCache } from './novaposhta-cache.entity';

const API_URL = 'https://api.novaposhta.ua/v2.0/json/';
const REQUEST_TIMEOUT_MS = 12_000;
const MIN_INTERVAL_MS = 350;
const CITIES_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const WAREHOUSES_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_CACHED_CITIES_WITH_WAREHOUSES = 20;
const PAGE_SIZE = 1000;
const MAX_PAGES = 20;

/** Типи відділень, які Нова Пошта позначає як поштомати. */
const LOCKER_TYPE_REFS = new Set([
  'f9316480-5f2d-425d-bc2c-ac7cd29decf0', // Поштомат
  '95dc212d-479c-4ffb-a8ab-8c1b9073d0bc', // Поштомат ПриватБанку
]);

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type NovaPoshtaSource = 'live' | 'cache' | 'stale' | 'unavailable';
export type NovaPoshtaWarehouseType = 'branch' | 'postomat' | 'all';

export interface NovaPoshtaCity {
  ref: string;
  name: string;
  area: string;
  settlementType: string;
}

export interface NovaPoshtaWarehouse {
  ref: string;
  number: string;
  description: string;
  type: 'branch' | 'postomat';
  typeLabel: string;
}

export interface DirectoryResult<T> {
  items: T[];
  source: NovaPoshtaSource;
  message?: string;
}

interface CachedEntry {
  items: unknown;
  fetchedAt: number;
}

interface NovaPoshtaResponse {
  success?: boolean;
  data?: unknown;
  errors?: string[];
}

/**
 * Клієнт публічного довідника Нової Пошти.
 *
 * Використовуються лише методи `Address.getCities` і
 * `Address.getWarehouses` — вони працюють без API-ключа. Запити
 * виконуються послідовно з невеликою паузою, бо без ключа діє спільний
 * ліміт. Відповіді кешуються в SQLite і в пам'яті.
 */
@Injectable()
export class NovaposhtaService {
  private readonly logger = new Logger(NovaposhtaService.name);
  private readonly memory = new Map<string, CachedEntry>();
  private queue: Promise<unknown> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    @InjectRepository(NovaPoshtaCache)
    private readonly cacheRepository: Repository<NovaPoshtaCache>,
  ) {}

  async searchCities(query: string): Promise<DirectoryResult<NovaPoshtaCity>> {
    const search = String(query ?? '').trim().slice(0, 60);

    if (search.length < 2) {
      return { items: [], source: 'cache' };
    }

    const key = `cities:${search.toLocaleLowerCase('uk-UA')}`;
    const cached = await this.readCache<NovaPoshtaCity[]>(key);

    if (cached && Date.now() - cached.fetchedAt < CITIES_TTL_MS) {
      return { items: cached.items, source: 'cache' };
    }

    try {
      const rows = await this.call('Address', 'getCities', {
        FindByString: search,
        Limit: '25',
        Page: '1',
      });

      const items = this.mapCities(rows, search);

      await this.writeCache(key, items);

      return { items, source: 'live' };
    } catch (error) {
      this.logger.warn(
        `Не вдалося завантажити міста Нової Пошти: ${describeError(error)}`,
      );

      if (cached) {
        return { items: cached.items, source: 'stale' };
      }

      return {
        items: [],
        source: 'unavailable',
        message:
          'Довідник Нової Пошти тимчасово недоступний. Введіть адресу вручну.',
      };
    }
  }

  async getWarehouses(
    cityRef: string,
    type: NovaPoshtaWarehouseType = 'all',
    query = '',
  ): Promise<DirectoryResult<NovaPoshtaWarehouse>> {
    const ref = String(cityRef ?? '').trim();

    if (!UUID_RE.test(ref)) {
      throw new BadRequestException('Некоректний ідентифікатор міста');
    }

    const key = `warehouses:${ref}`;
    const cached = await this.readCache<NovaPoshtaWarehouse[]>(key);
    const fresh = !!cached && Date.now() - cached.fetchedAt < WAREHOUSES_TTL_MS;

    if (fresh && cached) {
      return {
        items: this.filterWarehouses(cached.items, type, query),
        source: 'cache',
      };
    }

    try {
      const rows: unknown[] = [];

      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const batch = await this.call('Address', 'getWarehouses', {
          CityRef: ref,
          Limit: String(PAGE_SIZE),
          Page: String(page),
        });

        rows.push(...batch);

        if (batch.length < PAGE_SIZE) {
          break;
        }
      }

      const items = this.mapWarehouses(rows);

      await this.writeCache(key, items);
      await this.pruneWarehouseCache(key);

      return {
        items: this.filterWarehouses(items, type, query),
        source: 'live',
      };
    } catch (error) {
      this.logger.warn(
        `Не вдалося завантажити відділення Нової Пошти: ${describeError(error)}`,
      );

      if (cached) {
        return {
          items: this.filterWarehouses(cached.items, type, query),
          source: 'stale',
          message:
            'Немає зв’язку з Новою Поштою — показано збережений довідник.',
        };
      }

      return {
        items: [],
        source: 'unavailable',
        message:
          'Довідник Нової Пошти тимчасово недоступний. Введіть адресу вручну.',
      };
    }
  }

  private mapCities(rows: unknown[], search: string): NovaPoshtaCity[] {
    const needle = search.toLocaleLowerCase('uk-UA');
    const seen = new Set<string>();
    const items: NovaPoshtaCity[] = [];

    for (const row of rows) {
      const record = asRecord(row);
      const ref = text(record.Ref);
      const name = text(record.Description);

      if (!ref || !name || seen.has(ref)) {
        continue;
      }

      seen.add(ref);
      items.push({
        ref,
        name,
        area: text(record.AreaDescription),
        settlementType: text(record.SettlementTypeDescription),
      });
    }

    return items.sort((a, b) => {
      const aStarts = a.name.toLocaleLowerCase('uk-UA').startsWith(needle);
      const bStarts = b.name.toLocaleLowerCase('uk-UA').startsWith(needle);

      if (aStarts !== bStarts) {
        return aStarts ? -1 : 1;
      }

      return a.name.localeCompare(b.name, 'uk-UA');
    });
  }

  private mapWarehouses(rows: unknown[]): NovaPoshtaWarehouse[] {
    const seen = new Set<string>();
    const items: NovaPoshtaWarehouse[] = [];

    for (const row of rows) {
      const record = asRecord(row);
      const ref = text(record.Ref);
      const description = text(record.Description);

      if (!ref || !description || seen.has(ref)) {
        continue;
      }

      const category = text(record.CategoryOfWarehouse);
      const typeRef = text(record.TypeOfWarehouse);
      const isPostomat =
        category.toLowerCase() === 'postomat' ||
        LOCKER_TYPE_REFS.has(typeRef.toLowerCase());
      const type: 'branch' | 'postomat' = isPostomat
        ? 'postomat'
        : 'branch';

      seen.add(ref);
      items.push({
        ref,
        number: text(record.Number),
        description,
        type,
        typeLabel: type === 'postomat' ? 'Поштомат' : 'Відділення',
      });
    }

    return items.sort((a, b) => {
      const aNum = Number(a.number.replace(/\D/g, ''));
      const bNum = Number(b.number.replace(/\D/g, ''));

      if (Number.isFinite(aNum) && Number.isFinite(bNum) && aNum !== bNum) {
        return aNum - bNum;
      }

      return a.description.localeCompare(b.description, 'uk-UA');
    });
  }

  private filterWarehouses(
    items: NovaPoshtaWarehouse[],
    type: NovaPoshtaWarehouseType,
    query: string,
  ): NovaPoshtaWarehouse[] {
    const needle = String(query ?? '')
      .trim()
      .toLocaleLowerCase('uk-UA')
      .slice(0, 80);

    return items.filter((item) => {
      if (type !== 'all' && item.type !== type) {
        return false;
      }

      if (!needle) {
        return true;
      }

      return (
        item.description.toLocaleLowerCase('uk-UA').includes(needle) ||
        item.number.toLocaleLowerCase('uk-UA').includes(needle)
      );
    });
  }

  private async readCache<T>(
    key: string,
  ): Promise<{ items: T; fetchedAt: number } | null> {
    const inMemory = this.memory.get(key);

    if (inMemory) {
      return { items: inMemory.items as T, fetchedAt: inMemory.fetchedAt };
    }

    const row = await this.cacheRepository.findOne({ where: { key } });

    if (!row) {
      return null;
    }

    try {
      const items = JSON.parse(row.payload) as T;
      const fetchedAt = new Date(row.fetchedAt).getTime();
      this.memory.set(key, { items, fetchedAt });

      return { items, fetchedAt };
    } catch {
      return null;
    }
  }

  private async writeCache(key: string, items: unknown): Promise<void> {
    const fetchedAt = Date.now();

    this.memory.set(key, { items, fetchedAt });

    try {
      await this.cacheRepository.save({
        key,
        payload: JSON.stringify(items),
        fetchedAt: new Date(fetchedAt),
      });
    } catch (error) {
      // Кеш — допоміжний: якщо запис не вдався, довідник усе одно працює.
      this.logger.warn(`Не вдалося зберегти кеш Нової Пошти: ${describeError(error)}`);
    }
  }

  /** Тримаємо кеш відділень компактним: не більше 20 міст. */
  private async pruneWarehouseCache(currentKey: string): Promise<void> {
    try {
      const rows = await this.cacheRepository.find({
        where: { key: Like('warehouses:%') },
        order: { fetchedAt: 'ASC' },
      });

      const stale = rows.filter((row) => row.key !== currentKey);
      const excess = stale.length - (MAX_CACHED_CITIES_WITH_WAREHOUSES - 1);

      if (excess <= 0) {
        return;
      }

      const toRemove = stale.slice(0, excess);

      for (const row of toRemove) {
        this.memory.delete(row.key);
      }

      await this.cacheRepository.remove(toRemove);
    } catch (error) {
      this.logger.warn(`Не вдалося очистити кеш Нової Пошти: ${describeError(error)}`);
    }
  }

  /**
   * Послідовні запити до API з паузою. Без ключа Нова Пошта обмежує
   * частоту, а паралельні запити з автодоповнення могли б отримати 429.
   */
  private call(
    modelName: string,
    calledMethod: string,
    methodProperties: Record<string, string>,
  ): Promise<unknown[]> {
    const run = async (): Promise<unknown[]> => {
      const wait = Math.max(
        0,
        MIN_INTERVAL_MS - (Date.now() - this.lastRequestAt),
      );

      if (wait > 0) {
        await delay(wait);
      }

      this.lastRequestAt = Date.now();

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      try {
        const response = await fetch(API_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            apiKey: '',
            modelName,
            calledMethod,
            methodProperties,
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const payload = (await response.json()) as NovaPoshtaResponse;

        if (!payload.success || !Array.isArray(payload.data)) {
          const details = Array.isArray(payload.errors)
            ? payload.errors.join('; ')
            : 'невідома помилка';
          throw new Error(details);
        }

        return payload.data;
      } finally {
        clearTimeout(timer);
      }
    };

    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);

    return next;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.name === 'AbortError' ? 'таймаут запиту' : error.message;
  }

  return String(error);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
