import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Локальний кеш довідників Нової Пошти.
 *
 * Застосунок працює офлайн, тому раніше завантажені міста та відділення
 * зберігаються в PostgreSQL. Якщо інтернету немає, оформлення замовлення
 * не ламається: дані беруться з кешу або вводяться вручну.
 */
@Entity({ name: 'nova_poshta_cache' })
export class NovaPoshtaCache {
  @PrimaryColumn({ name: 'cache_key', type: 'varchar', length: 160 })
  key!: string;

  @Column({ type: 'text' })
  payload!: string;

  @Column({ name: 'fetched_at', type: 'timestamp' })
  fetchedAt!: Date;
}
