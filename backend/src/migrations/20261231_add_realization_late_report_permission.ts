import { MigrationInterface, QueryRunner } from 'typeorm';

// Nadaje realization.lateReport (raport „po terminie”) roli management_board na istniejącej bazie.
// Admin ma `all`. Poprzednia wartość trafia do realization_migration_grants (tabela z migracji R-01).
export class AddRealizationLateReportPermission1798632000006 implements MigrationInterface {
  name = 'AddRealizationLateReportPermission1798632000006';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO realization_migration_grants (target_type, target_id, action, previous_value, had_module)
      SELECT 'role', id, 'lateReport', permissions->'realization'->'lateReport', COALESCE(permissions ? 'realization', FALSE)
      FROM roles
      WHERE name = 'management_board' AND NOT (COALESCE(permissions, '{}'::jsonb) ? 'all')
        AND permissions->'realization'->'lateReport' IS DISTINCT FROM 'true'::jsonb
      ON CONFLICT DO NOTHING
    `);
    await queryRunner.query(`
      UPDATE roles SET permissions = jsonb_set(COALESCE(permissions, '{}'::jsonb), '{realization}',
        COALESCE(permissions->'realization', '{}'::jsonb) || '{"lateReport":true}'::jsonb, true)
      WHERE name = 'management_board' AND NOT (COALESCE(permissions, '{}'::jsonb) ? 'all')
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      DECLARE g RECORD;
      BEGIN
        FOR g IN SELECT * FROM realization_migration_grants WHERE target_type = 'role' AND action = 'lateReport' LOOP
          UPDATE roles SET permissions = CASE WHEN g.previous_value IS NULL
              THEN permissions #- ARRAY['realization', g.action]
              ELSE jsonb_set(permissions, ARRAY['realization', g.action], g.previous_value) END
            WHERE id = g.target_id AND permissions->'realization'->g.action = 'true'::jsonb;
          UPDATE roles SET permissions = permissions - 'realization'
            WHERE id = g.target_id AND NOT g.had_module AND permissions->'realization' = '{}'::jsonb;
        END LOOP;
        DELETE FROM realization_migration_grants WHERE target_type = 'role' AND action = 'lateReport';
      END $$;
    `);
  }
}
