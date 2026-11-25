import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { decimalTransformer } from '../../common/transformers/decimal.transformer';
import { Store } from '../../stores/entities/store.entity';
import { Product } from '../../products/entities/product.entity';

@Entity({ name: 'store_products' })
@Unique(['storeId', 'productId'])
export class StoreProduct {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ name: 'store_id' })
  storeId!: string;

  @Index()
  @Column({ name: 'product_id' })
  productId!: string;

  @ManyToOne(() => Store, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'store_id' })
  store!: Store;

  @ManyToOne(() => Product, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_id' })
  product!: Product;

  /** Віртуальний залишок у конкретному магазині (для дропшипінгу).
   *  Якщо 0 або null — товар недоступний для замовлення. */
  @Column({ name: 'virtual_stock', type: 'int', default: 0 })
  virtualStock!: number;

  /** Очікуваний надходження (замовлено у постачальника, ще не отримано). */
  @Column({ name: 'incoming_stock', type: 'int', default: 0 })
  incomingStock!: number;

  /** Точка повторного замовлення: якщо virtualStock <= reorderPoint — сповіщення дропшипера. */
  @Column({ name: 'reorder_point', type: 'int', default: 0 })
  reorderPoint!: number;

  /** Різдрібна ціна, встановлена дропшипером для цього товару в цьому магазині.
   *  Якщо null — використовується markup магазину (markupPercent/markupRules).
   *  Якщо задано — має пріоритет над markup. */
  @Column({
    name: 'retail_price',
    type: 'decimal',
    precision: 10,
    scale: 2,
    nullable: true,
    transformer: decimalTransformer,
  })
  retailPrice!: number | null;

  /** Чи активний товар у цьому магазині (можна приховати без видалення зв'язку). */
  @Column({ name: 'is_active', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}