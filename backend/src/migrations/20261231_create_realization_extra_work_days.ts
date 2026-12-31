import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRealizationExtraWorkDays1798632000005 implements MigrationInterface {
  name = 'CreateRealizationExtraWorkDays1798632000005';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS realization_extra_work_days (
        id SERIAL PRIMARY KEY,
        brigade_member_id INTEGER NOT NULL REFERENCES brigade_members(id) ON DELETE RESTRICT,
        work_date DATE NOT NULL,
        order_id INTEGER NOT NULL REFERENCES realization_orders(id) ON DELETE RESTRICT,
        reason TEXT,
        late BOOLEAN NOT NULL,
        created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        removed_at TIMESTAMPTZ,
        removed_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        removal_reason TEXT,
        removal_late BOOLEAN
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_realization_extra_work_days_active
        ON realization_extra_work_days(brigade_member_id, work_date) WHERE removed_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_realization_extra_work_days_order ON realization_extra_work_days(order_id);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS realization_extra_work_days;`);
  }
}
