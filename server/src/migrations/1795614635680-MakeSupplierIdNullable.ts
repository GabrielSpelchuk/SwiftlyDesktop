import { MigrationInterface, QueryRunner } from "typeorm";

export class MakeSupplierIdNullable1795614635680 implements MigrationInterface {
    name = 'MakeSupplierIdNullable1795614635680'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "orders" DROP CONSTRAINT "FK_b889f777ff0b695e52f7a9ee217"`);
        await queryRunner.query(`ALTER TABLE "orders" ALTER COLUMN "supplier_id" DROP NOT NULL`);
        await queryRunner.query(`ALTER TABLE "orders" ADD CONSTRAINT "FK_b889f777ff0b695e52f7a9ee217" FOREIGN KEY ("supplier_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "orders" DROP CONSTRAINT "FK_b889f777ff0b695e52f7a9ee217"`);
        await queryRunner.query(`ALTER TABLE "orders" ALTER COLUMN "supplier_id" SET NOT NULL`);
        await queryRunner.query(`ALTER TABLE "orders" ADD CONSTRAINT "FK_b889f777ff0b695e52f7a9ee217" FOREIGN KEY ("supplier_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

}
