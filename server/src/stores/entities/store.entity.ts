import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { decimalTransformer } from '../../common/transformers/decimal.transformer';
import { User } from '../../users/entities/user.entity';
import { DEFAULT_MARKUP_PERCENT } from '../../utils/pricing';
import type { MarkupRule } from '../../utils/pricing';

/**
 * Магазин дропшипера — єдина публічна вітрина в системі.
 *
 * Постачальник публічної вітрини не має взагалі: його каталог доступний
 * лише авторизованим дропшиперам. Покупець завжди «належить» магазину
 * (users.store_id), тому замовлення неможливо зробити в обхід дропшипера.
 */
@Entity({ name: 'stores' })
export class Store {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Один дропшипер — один магазин. */
  @Index({ unique: true })
  @Column({ name: 'owner_id', type: 'varchar' })
  ownerId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'owner_id' })
  owner!: User;

  @Column()
  name!: string;

  @Index({ unique: true })
  @Column()
  slug!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  /** Націнка магазину у відсотках до оптової ціни постачальника. */
  @Column({
    name: 'markup_percent',
    type: 'decimal',
    precision: 5,
    scale: 2,
    default: DEFAULT_MARKUP_PERCENT,
    transformer: decimalTransformer,
  })
  markupPercent!: number;

  /**
   * Додаткові правила націнки за діапазонами оптових цін.
   * null — діє лише базова markup_percent.
   */
  @Column({ name: 'markup_rules', type: 'simple-json', nullable: true })
  markupRules!: MarkupRule[] | null;

  /** Секрет для посилання на вітрину: /s/<slug>/<token>. */
  @Column({ name: 'public_token', type: 'varchar' })
  publicToken!: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
