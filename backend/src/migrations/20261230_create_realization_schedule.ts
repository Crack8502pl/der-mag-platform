import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRealizationSchedule1798632000001 implements MigrationInterface {
  name = 'CreateRealizationSchedule1798632000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS realization_schedule_entries (
        id SERIAL PRIMARY KEY,
        order_id INTEGER NOT NULL REFERENCES realization_orders(id) ON DELETE RESTRICT,
        order_task_id INTEGER REFERENCES realization_order_tasks(id) ON DELETE RESTRICT,
        brigade_id INTEGER NOT NULL REFERENCES brigades(id) ON DELETE RESTRICT,
        starts_at TIMESTAMPTZ NOT NULL,
        ends_at TIMESTAMPTZ NOT NULL,
        note TEXT,
        created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        deleted_at TIMESTAMPTZ,
        deleted_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT chk_realization_schedule_range CHECK (ends_at > starts_at AND ends_at - starts_at <= interval '14 days')
      );
      CREATE INDEX IF NOT EXISTS idx_realization_schedule_brigade ON realization_schedule_entries(brigade_id, starts_at) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_realization_schedule_order ON realization_schedule_entries(order_id) WHERE deleted_at IS NULL;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS realization_schedule_entries;`);
  }
}
