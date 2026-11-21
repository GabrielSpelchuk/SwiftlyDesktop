/**
 * Ціноутворення в дропшипінгу.
 *
 * Оптову ціну задає постачальник. Роздрібну — дропшипер через націнку
 * свого магазину. Тому в базі немає retail_price: ціна завжди
 * обчислюється на сервері, і постачальник не може «призначити» роздріб.
 */

export const DEFAULT_MARKUP_PERCENT = 30;

/** Верхня межа націнки — щоб випадкове 100000% не зламало вітрину. */
export const MAX_MARKUP_PERCENT = 500;

export function normalizeMarkup(markupPercent: unknown): number {
  const markup = Number(markupPercent);

  if (!Number.isFinite(markup)) {
    return DEFAULT_MARKUP_PERCENT;
  }

  return Math.min(Math.max(markup, 0), MAX_MARKUP_PERCENT);
}

export function resolveRetailPrice(
  wholesalePrice: number | string,
  markupPercent: number | string | null | undefined,
): number {
  const wholesale = Number(wholesalePrice);
  const base = Number.isFinite(wholesale) ? wholesale : 0;
  const markup = normalizeMarkup(markupPercent);

  return Number((base * (1 + markup / 100)).toFixed(2));
}

/**
 * Правило націнки для діапазону оптових цін.
 *
 * Дропшипер може задати не одну націнку на весь магазин, а декілька
 * правил: наприклад, на дешеві товари — 60%, на дорогі — 25%.
 * Межі включні; правила не перетинаються.
 */
export interface MarkupRule {
  minPrice: number;
  maxPrice: number | null;
  markupPercent: number;
}

/** Націнка, що діє для конкретної оптової ціни (перше правило виграє). */
export function resolveMarkupPercent(
  wholesalePrice: number | string,
  defaultMarkup: number | string | null | undefined,
  rules?: MarkupRule[] | null,
): number {
  const price = Number(wholesalePrice);

  if (Array.isArray(rules)) {
    for (const rule of rules) {
      const min = Number(rule?.minPrice);
      const max =
        rule?.maxPrice === null || rule?.maxPrice === undefined
          ? null
          : Number(rule.maxPrice);

      if (!Number.isFinite(min) || !Number.isFinite(price)) {
        continue;
      }

      if (price >= min && (max === null || price <= max)) {
        return normalizeMarkup(rule.markupPercent);
      }
    }
  }

  return normalizeMarkup(defaultMarkup);
}

/** Роздрібна ціна з урахуванням правил націнки магазину. */
export function resolveRetailPriceFor(
  wholesalePrice: number | string,
  defaultMarkup: number | string | null | undefined,
  rules?: MarkupRule[] | null,
): number {
  const wholesale = Number(wholesalePrice);
  const base = Number.isFinite(wholesale) ? wholesale : 0;
  const markup = resolveMarkupPercent(wholesalePrice, defaultMarkup, rules);

  return Number((base * (1 + markup / 100)).toFixed(2));
}

const TRANSLITERATION: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie',
  ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l',
  м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u',
  ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '',
  ю: 'iu', я: 'ia', ы: 'y', э: 'e', ё: 'e', ъ: '',
};

/** «Магазин Олени» → «mahazyn-oleni». Потрібно для адреси вітрини. */
export function slugify(value: string, fallback = 'store'): string {
  const slug = String(value ?? '')
    .toLowerCase()
    .split('')
    .map((char) => TRANSLITERATION[char] ?? char)
    .join('')
    .replace(/['’`"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

  return slug || fallback;
}
