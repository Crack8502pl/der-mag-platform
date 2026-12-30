import { MigrationInterface, QueryRunner } from 'typeorm';

const CREATE_GRANTS_TABLE = `
  CREATE TABLE IF NOT EXISTS realization_migration_grants (
    target_type VARCHAR(20) NOT NULL,
    target_id INTEGER NOT NULL,
    action VARCHAR(30) NOT NULL,
    previous_value JSONB,
    had_module BOOLEAN NOT NULL,
    PRIMARY KEY (target_type, target_id, action)
  )
`;

// Zapamiętuje tylko akcje, które up() faktycznie zmieni (wraz z poprzednią wartością).
const recordGrants = (targetType: 'role' | 'function_group', table: string, column: string) => `
  INSERT INTO realization_migration_grants (target_type, target_id, action, previous_value, had_module)
  SELECT '${targetType}', t.id, a.key, t.permissions->'realization'->a.key, COALESCE(t.permissions ? 'realization', FALSE)
  FROM ${table} t CROSS JOIN jsonb_each($1::jsonb) a
  WHERE t.${column} = $2 AND NOT (COALESCE(t.permissions, '{}'::jsonb) ? 'all')
    AND t.permissions->'realization'->a.key IS DISTINCT FROM a.value
  ON CONFLICT DO NOTHING
`;

export class CreateRealizationOrders1798632000000 implements MigrationInterface {
  name = 'CreateRealizationOrders1798632000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE SEQUENCE IF NOT EXISTS realization_order_seq START 1;
      CREATE TABLE IF NOT EXISTS realization_orders (
        id SERIAL PRIMARY KEY,
        order_number VARCHAR(20) NOT NULL UNIQUE,
        contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE RESTRICT,
        title VARCHAR(200) NOT NULL,
        description TEXT,
        status VARCHAR(20) NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED','IN_PROGRESS','COMPLETED','CANCELLED')),
        planned_start_at TIMESTAMPTZ,
        planned_end_at TIMESTAMPTZ,
        created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        cancelled_reason TEXT,
        completed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT chk_realization_orders_dates CHECK (planned_start_at IS NULL OR planned_end_at IS NULL OR planned_end_at >= planned_start_at)
      );
      CREATE INDEX IF NOT EXISTS idx_realization_orders_contract ON realization_orders(contract_id);
      CREATE INDEX IF NOT EXISTS idx_realization_orders_status ON realization_orders(status);
      CREATE TABLE IF NOT EXISTS realization_order_tasks (
        id SERIAL PRIMARY KEY,
        order_id INTEGER NOT NULL REFERENCES realization_orders(id) ON DELETE RESTRICT,
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
        status VARCHAR(20) NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED','IN_PROGRESS','SUBMITTED','REJECTED','ACCEPTED','REMOVED')),
        release_kind VARCHAR(20) CHECK (release_kind IN ('NO_LOGISTICS','OVERRIDE')),
        release_reason TEXT,
        released_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        released_at TIMESTAMPTZ,
        started_at TIMESTAMPTZ,
        accepted_at TIMESTAMPTZ,
        sync_error TEXT,
        added_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        removed_at TIMESTAMPTZ,
        removed_reason TEXT,
        CONSTRAINT chk_realization_order_tasks_release CHECK ((release_kind IS NULL) = (release_reason IS NULL)),
        CONSTRAINT chk_realization_order_tasks_removed CHECK ((status = 'REMOVED') = (removed_at IS NOT NULL))
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_realization_order_tasks_task ON realization_order_tasks(task_id) WHERE status <> 'REMOVED';
      CREATE INDEX IF NOT EXISTS idx_realization_order_tasks_order ON realization_order_tasks(order_id);
      CREATE TABLE IF NOT EXISTS realization_type_settings (
        system_type VARCHAR(50) PRIMARY KEY,
        requires_prefabrication BOOLEAN NOT NULL,
        linear_object BOOLEAN NOT NULL DEFAULT FALSE,
        gps_tolerance_m INTEGER,
        excluded BOOLEAN NOT NULL DEFAULT FALSE,
        updated_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT chk_realization_type_settings_tolerance CHECK (
          (linear_object AND gps_tolerance_m IS NULL) OR (NOT linear_object AND gps_tolerance_m IS NOT NULL AND gps_tolerance_m BETWEEN 10 AND 100000))
      );
      INSERT INTO realization_type_settings (system_type, requires_prefabrication, linear_object, gps_tolerance_m, excluded) VALUES
        ('SMOKIP_A', TRUE, FALSE, 200, FALSE), ('SMOKIP_B', TRUE, FALSE, 200, FALSE), ('SMW', TRUE, FALSE, 200, FALSE),
        ('SDIP', TRUE, FALSE, 200, FALSE), ('LAN', TRUE, TRUE, NULL, FALSE), ('SKD', TRUE, FALSE, 200, FALSE),
        ('CCTV', TRUE, FALSE, 200, FALSE), ('SSWIN', FALSE, FALSE, 200, FALSE), ('SSP', FALSE, FALSE, 200, FALSE),
        ('SUG', FALSE, FALSE, 200, FALSE), ('ZASILANIE', FALSE, FALSE, 200, FALSE), ('OTK', FALSE, TRUE, NULL, FALSE),
        ('SERWIS', FALSE, FALSE, 200, TRUE)
      ON CONFLICT (system_type) DO NOTHING;
    `);

    await queryRunner.query(CREATE_GRANTS_TABLE);

    const roleGrants: [string, string][] = [
      ['management_board', '{"read":true,"report":true}'],
      ['manager', '{"read":true,"plan":true,"verifyTime":true,"settings":true,"report":true}'],
      ['coordinator', '{"read":true,"plan":true,"report":true}'],
      ['worker', '{"read":true,"execute":true}'],
      ['viewer', '{"read":true}'],
    ];
    for (const [role, actions] of roleGrants) {
      await queryRunner.query(recordGrants('role', 'roles', 'name'), [actions, role]);
      await queryRunner.query(`
        UPDATE roles SET permissions = jsonb_set(COALESCE(permissions,'{}'::jsonb), '{realization}', COALESCE(permissions->'realization','{}'::jsonb) || $1::jsonb, true) WHERE name = $2 AND NOT (COALESCE(permissions,'{}'::jsonb) ? 'all')
      `, [actions, role]);
    }

    await queryRunner.query(`
      WITH created AS (
      INSERT INTO function_groups (key, name, description, permissions) VALUES
       ('REALIZATION_QA', 'Kontrola jakości realizacji (QA)', 'Akceptuje odbiór realizacji jako QA.', '{"realization":{"read":true,"verifyTime":true}}'),
       ('SITE_MANAGERS', 'Kierownicy robót', 'Akceptują odbiór realizacji jako kierownik robót.', '{"realization":{"read":true,"verifyTime":true}}'),
       ('TECHNICAL_REVIEW', 'Dział techniczny', NULL, '{"realization":{"read":true,"verifyTime":true}}')
      ON CONFLICT (key) DO NOTHING
      RETURNING id
      )
      INSERT INTO realization_migration_grants (target_type, target_id, action, previous_value, had_module)
      SELECT CASE WHEN a.action = '' THEN 'group_created' ELSE 'function_group' END, created.id, a.action, NULL::jsonb, FALSE
      FROM created CROSS JOIN unnest(ARRAY['', 'read', 'verifyTime']) AS a(action)
      ON CONFLICT DO NOTHING;
    `);

    for (const key of ['REALIZATION_QA', 'SITE_MANAGERS', 'TECHNICAL_REVIEW']) {
      await queryRunner.query(recordGrants('function_group', 'function_groups', 'key'), ['{"read":true,"verifyTime":true}', key]);
    }

    await queryRunner.query(`
      UPDATE function_groups
      SET permissions = jsonb_set(
        COALESCE(permissions, '{}'::jsonb),
        '{realization}',
        COALESCE(permissions->'realization', '{}'::jsonb) || '{"read":true,"verifyTime":true}'::jsonb,
        true)
      WHERE key IN ('REALIZATION_QA','SITE_MANAGERS','TECHNICAL_REVIEW')
    `);
  }

  // Cofa wyłącznie to, co dodało up() (rejestr realization_migration_grants).
  // Akcja zmieniona po migracji (inna niż true) i własne wpisy ról oraz funkcji zostają.
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(CREATE_GRANTS_TABLE);
    await queryRunner.query(`
      DO $$
      DECLARE g RECORD;
      BEGIN
        FOR g IN SELECT * FROM realization_migration_grants WHERE target_type = 'role' LOOP
          UPDATE roles SET permissions = CASE WHEN g.previous_value IS NULL
              THEN permissions #- ARRAY['realization', g.action]
              ELSE jsonb_set(permissions, ARRAY['realization', g.action], g.previous_value) END
            WHERE id = g.target_id AND permissions->'realization'->g.action = 'true'::jsonb;
          UPDATE roles SET permissions = permissions - 'realization'
            WHERE id = g.target_id AND NOT g.had_module AND permissions->'realization' = '{}'::jsonb;
        END LOOP;
        FOR g IN SELECT * FROM realization_migration_grants WHERE target_type = 'function_group' LOOP
          UPDATE function_groups SET permissions = CASE WHEN g.previous_value IS NULL
              THEN permissions #- ARRAY['realization', g.action]
              ELSE jsonb_set(permissions, ARRAY['realization', g.action], g.previous_value) END
            WHERE id = g.target_id AND permissions->'realization'->g.action = 'true'::jsonb;
          UPDATE function_groups SET permissions = permissions - 'realization'
            WHERE id = g.target_id AND NOT g.had_module AND permissions->'realization' = '{}'::jsonb;
        END LOOP;
      END $$;

      -- Funkcja utworzona przez up() znika tylko, gdy nie ma członków ani własnych uprawnień.
      DELETE FROM function_groups f USING realization_migration_grants m
        WHERE m.target_type = 'group_created' AND m.target_id = f.id AND f.permissions = '{}'::jsonb
          AND NOT EXISTS (SELECT 1 FROM user_function_groups u WHERE u.function_group_id = f.id);

      DROP TABLE IF EXISTS realization_migration_grants;
      DROP TABLE IF EXISTS realization_order_tasks;
      DROP TABLE IF EXISTS realization_orders;
      DROP TABLE IF EXISTS realization_type_settings;
      DROP SEQUENCE IF EXISTS realization_order_seq;
    `);
  }
}
