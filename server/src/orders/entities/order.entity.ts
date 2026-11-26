import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { decimalTransformer } from '../../common/transformers/decimal.transformer';
import { OrderItem } from '../../order-items/entities/order-item.entity';
import { User } from '../../users/entities/user.entity';
import { ORDER_SOURCE } from '../../utils/orderSource';
import { ORDER_STATUS } from '../../utils/orderStatus';
import { Store } from '../../stores/entities/store.entity';

@Entity({ name: 'orders' })
@Index(['placedById'])
@Index(['supplierId'])
@Index(['storeId'])
@Index(['dropshipperId'])
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    type: 'simple-enum',
    enum: ORDER_STATUS,
    default: ORDER_STATUS.NEW,
  })
  status!: ORDER_STATUS;

  @Column({ type: 'simple-enum', enum: ORDER_SOURCE })
  source!: ORDER_SOURCE;

  @Column({ name: 'customer_name' })
  customerName!: string;

  @Column({ name: 'customer_phone' })
  customerPhone!: string;

  @Column({ name: 'customer_address', type: 'text' })
  customerAddress!: string;

  /**
   * Спосіб доставки. `manual` — звичайний текст, `novaposhta` — вибір
   * відділення або поштомату з довідника. Адреса дублюється в
   * customerAddress, щоб старі екрани й рахунки працювали без змін.
   */
  @Column({
    name: 'delivery_provider',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  deliveryProvider!: 'novaposhta' | 'manual' | null;

  @Column({
    name: 'delivery_type',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  deliveryType!: 'branch' | 'postomat' | null;

  @Column({
    name: 'delivery_city_ref',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  deliveryCityRef!: string | null;

  @Column({
    name: 'delivery_city',
    type: 'varchar',
    length: 200,
    nullable: true,
  })
  deliveryCity!: string | null;

  @Column({
    name: 'delivery_warehouse_ref',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  deliveryWarehouseRef!: string | null;

  @Column({
    name: 'delivery_warehouse',
    type: 'text',
    nullable: true,
  })
  deliveryWarehouse!: string | null;

  @Column({ name: 'tracking_number', type: 'varchar', nullable: true })
  trackingNumber!: string | null;

  /** Чи це правдивий дропшипінг: постачальник відправляє безпосередньо клієнту. */
  @Column({ name: 'is_dropship', type: 'boolean', default: false })
  isDropship!: boolean;

  /** ID пов'язаного B2B-замовлення (для зв'язку B2C ↔ B2B у дропшипінгу). */
  @Column({ name: 'b2b_order_id', type: 'uuid', nullable: true })
  b2bOrderId!: string | null;

  /**
   * ID батьківського B2C-замовлення для автоматично створених B2B-замовлень
   * постачальникам. Одне B2C-замовлення може мати кілька таких дітей, якщо
   * товари в кошику належать різним постачальникам.
   */
  @Column({ name: 'parent_order_id', type: 'uuid', nullable: true })
  @Index()
  parentOrderId!: string | null;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  @Column({
    name: 'total_wholesale',
    type: 'decimal',
    precision: 12,
    scale: 2,
    transformer: decimalTransformer,
  })
  totalWholesale!: number;

  @Column({
    name: 'total_retail',
    type: 'decimal',
    precision: 12,
    scale: 2,
    transformer: decimalTransformer,
  })
  totalRetail!: number;

  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  profit!: number;

  @Column({ name: 'placed_by', type: 'varchar', nullable: true })
  placedById!: string | null;

  @ManyToOne(() => User, (user) => user.placedOrders, {
    nullable: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'placed_by' })
  placedBy!: User | null;

  /** Магазин, через який продано товар (завжди магазин дропшипера). */
  @Column({ name: 'store_id', type: 'varchar', nullable: true })
  storeId!: string | null;

  @ManyToOne(() => Store, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'store_id' })
  store!: Store | null;

  /** Дропшипер, якому належить прибуток із замовлення. */
  @Column({ name: 'dropshipper_id', type: 'varchar', nullable: true })
  dropshipperId!: string | null;

  @ManyToOne(() => User, (user) => user.dropshipperOrders, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'dropshipper_id' })
  dropshipper!: User | null;

  @Column({ name: 'supplier_id', type: 'varchar', nullable: true })
  supplierId!: string | null;

  @ManyToOne(() => User, (user) => user.supplierOrders, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'supplier_id' })
  supplier!: User | null;

  @OneToMany(() => OrderItem, (orderItem) => orderItem.order, {
    cascade: true,
  })
  items!: OrderItem[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
