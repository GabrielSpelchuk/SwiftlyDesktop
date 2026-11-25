import { ValueTransformer } from 'typeorm';

/**
 * PostgreSQL повертає numeric/decimal як рядки, а SQLite повертав числа.
 * Для API та фронтенду зберігаємо звичний числовий тип.
 */
export const decimalTransformer: ValueTransformer = {
  to: (value?: number | null) => value,
  from: (value?: string | number | null) =>
    value === null || value === undefined ? value : Number(value),
};
