import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddParentOrderIdToOrders1795700000000
  implements MigrationInterface
{
  name = 'AddParentOrderIdToOrders1795700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "parent_order_id" uuid`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_orders_parent_order_id" ON "orders" ("parent_order_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_orders_parent_order_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" DROP COLUMN IF EXISTS "parent_order_id"`,
    );
  }
}
