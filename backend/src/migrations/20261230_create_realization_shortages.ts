import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRealizationShortages1798632000004 implements MigrationInterface {
  name = 'CreateRealizationShortages1798632000004';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS realization_shortages (
        id SERIAL PRIMARY KEY,
        completion_item_id INTEGER NOT NULL,
        material_name VARCHAR(300) NOT NULL,
        substitute TEXT,
        accept_reason TEXT NOT NULL,
        accepted_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT uq_realization_shortages_item UNIQUE (completion_item_id),
        CONSTRAINT chk_realization_shortages_reason CHECK (length(btrim(accept_reason)) >= 10)
      );
      CREATE TABLE IF NOT EXISTS realization_shortage_tasks (
        id SERIAL PRIMARY KEY,
        shortage_id INTEGER NOT NULL REFERENCES realization_shortages(id) ON DELETE RESTRICT,
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
        supplemented_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        supplemented_at TIMESTAMPTZ,
        CONSTRAINT uq_realization_shortage_tasks UNIQUE (shortage_id, task_id)
      );
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS realization_shortage_tasks;
      DROP TABLE IF EXISTS realization_shortages;
    `);
  }
}
