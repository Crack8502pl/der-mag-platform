import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRailwayReferenceData1796040000000 implements MigrationInterface {
  name = 'AddRailwayReferenceData1796040000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE railway_lines
        ADD COLUMN IF NOT EXISTS km_from_plk DECIMAL(8,3),
        ADD COLUMN IF NOT EXISTS km_to_plk DECIMAL(8,3),
        ADD COLUMN IF NOT EXISTS other_manager VARCHAR(100),
        ADD COLUMN IF NOT EXISTS gauge INTEGER NOT NULL DEFAULT 1435,
        ADD COLUMN IF NOT EXISTS source VARCHAR(255),
        ADD COLUMN IF NOT EXISTS verified_at DATE,
        ADD COLUMN IF NOT EXISTS in_annex1 BOOLEAN NOT NULL DEFAULT false;

      CREATE TABLE IF NOT EXISTS railway_corridors (
        id SERIAL PRIMARY KEY,
        code VARCHAR(20) NOT NULL UNIQUE,
        type VARCHAR(10) NOT NULL CHECK (type IN ('AGC', 'AGTC')),
        name VARCHAR(200) NOT NULL,
        derived BOOLEAN NOT NULL DEFAULT false
      );

      CREATE TABLE IF NOT EXISTS railway_line_code_migration_1796040000000 (
        railway_line_id INTEGER PRIMARY KEY,
        original_code VARCHAR(20) NOT NULL UNIQUE,
        canonical_code VARCHAR(20) NOT NULL
      );

      CREATE TABLE IF NOT EXISTS railway_corridor_segments (
        id SERIAL PRIMARY KEY,
        corridor_id INTEGER NOT NULL REFERENCES railway_corridors(id) ON DELETE CASCADE,
        railway_line_id INTEGER NOT NULL REFERENCES railway_lines(id) ON DELETE RESTRICT,
        segment_order INTEGER NOT NULL,
        from_point VARCHAR(200) NOT NULL,
        to_point VARCHAR(200) NOT NULL,
        km_from DECIMAL(8,3),
        km_to DECIMAL(8,3),
        direction VARCHAR(40),
        CONSTRAINT uq_railway_corridor_segment_order UNIQUE (corridor_id, segment_order)
      );
      CREATE INDEX IF NOT EXISTS idx_railway_corridor_segments_line ON railway_corridor_segments(railway_line_id);
    `);

    await queryRunner.query(`
      DO $$
      DECLARE
        legacy_line RECORD;
        target_code TEXT;
      BEGIN
        FOR legacy_line IN
          SELECT id, code FROM railway_lines WHERE code ~ '^LK-[0-9]+$' ORDER BY id
        LOOP
          target_code := ltrim(substring(legacy_line.code FROM 4), '0');
          IF target_code = '' THEN
            target_code := '0';
          END IF;
          IF EXISTS (SELECT 1 FROM railway_lines WHERE code = target_code AND id <> legacy_line.id) THEN
            RAISE EXCEPTION 'Cannot rename railway line % to %: target code already exists',
              legacy_line.code, target_code;
          END IF;

          INSERT INTO railway_line_code_migration_1796040000000
            (railway_line_id, original_code, canonical_code)
          VALUES (legacy_line.id, legacy_line.code, target_code)
          ON CONFLICT (railway_line_id) DO NOTHING;

          IF to_regclass('railway_stations') IS NOT NULL THEN
            UPDATE railway_stations SET line_code = target_code WHERE line_code = legacy_line.code;
          END IF;
          UPDATE railway_lines SET code = target_code WHERE id = legacy_line.id;
        END LOOP;
      END $$;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS railway_corridor_segments;
      DROP TABLE IF EXISTS railway_corridors;

      DO $$
      DECLARE
        migration_record RECORD;
      BEGIN
        FOR migration_record IN
          SELECT railway_line_id, original_code, canonical_code
          FROM railway_line_code_migration_1796040000000
          ORDER BY railway_line_id
        LOOP
          IF EXISTS (
            SELECT 1 FROM railway_lines
            WHERE code = migration_record.original_code
              AND id <> migration_record.railway_line_id
          ) THEN
            RAISE EXCEPTION 'Cannot restore railway line % to %: target code already exists',
              migration_record.canonical_code, migration_record.original_code;
          END IF;

          IF to_regclass('railway_stations') IS NOT NULL THEN
            UPDATE railway_stations
            SET line_code = migration_record.original_code
            WHERE line_code = migration_record.canonical_code;
          END IF;
          UPDATE railway_lines
          SET code = migration_record.original_code
          WHERE id = migration_record.railway_line_id;
        END LOOP;
      END $$;

      DROP TABLE IF EXISTS railway_line_code_migration_1796040000000;

      ALTER TABLE railway_lines
        DROP COLUMN IF EXISTS km_from_plk,
        DROP COLUMN IF EXISTS km_to_plk,
        DROP COLUMN IF EXISTS other_manager,
        DROP COLUMN IF EXISTS gauge,
        DROP COLUMN IF EXISTS source,
        DROP COLUMN IF EXISTS verified_at,
        DROP COLUMN IF EXISTS in_annex1;
    `);
  }
}
