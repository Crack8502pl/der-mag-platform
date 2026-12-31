import { DataSource, TableColumn, Table } from 'typeorm';
import { AppDataSource } from '../../../src/config/database';
import { CreateRealizationOrders1798632000000 } from '../../../src/migrations/20261230_create_realization_orders';
import { CreateFunctionGroups1793553600000 } from '../../../src/migrations/20261101_create_function_groups';
import { User } from '../../../src/entities/User';
import { Role } from '../../../src/entities/Role';
import { Contract } from '../../../src/entities/Contract';
import { Task } from '../../../src/entities/Task';

const databaseUrl = process.env.FORM_ENGINE_TEST_DATABASE_URL;
const describePostgres = databaseUrl ? describe : describe.skip;

describePostgres('Migracja R-01: Tworzenie tabel realizacji', () => {
  let source: DataSource;
  const schema = `realization_migration_test_${process.pid}`;
  const migration = new CreateRealizationOrders1798632000000();

  beforeAll(async () => {
    source = new DataSource({
      type: 'postgres', url: databaseUrl, schema, entities: AppDataSource.options.entities,
      synchronize: false, extra: { options: `-c search_path=${schema}`, max: 10 },
    });
    await source.initialize();
  }, 30000);

  afterAll(async () => {
    if (source?.isInitialized) {
      await source.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await source.destroy();
    }
  });

  async function run(operation: 'up' | 'down') {
    const runner = source.createQueryRunner();
    try {
      await migration[operation](runner);
    } finally {
      await runner.release();
    }
  }

  /** Schemat sprzed migracji: minimalne tabele domenowe i funkcje. */
  async function prepareSchema() {
    const runner = source.createQueryRunner();
    try {
      await runner.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await runner.query(`CREATE SCHEMA "${schema}"`);
      for (const entity of [User, Role, Contract, Task]) {
        const metadata = source.getMetadata(entity);
        await runner.createTable(new Table({
          name: metadata.tableName,
          columns: metadata.columns.map(column => new TableColumn({
            name: column.databaseName, type: source.driver.normalizeType(column),
            length: column.length || undefined, precision: column.precision, scale: column.scale,
            isPrimary: column.isPrimary, isGenerated: column.isGenerated,
            generationStrategy: column.isGenerated ? 'increment' : undefined,
            isNullable: !column.isPrimary, isArray: column.isArray,
          })),
        }));
      }
      await new CreateFunctionGroups1793553600000().up(runner);
    } finally {
      await runner.release();
    }
  }

  async function insertRole(name: string, permissions: object) {
    await source.query(`INSERT INTO roles (name, permissions) VALUES ($1, $2)`, [name, JSON.stringify(permissions)]);
  }

  async function insertGroup(key: string, permissions: object) {
    await source.query(
      `INSERT INTO function_groups (key, name, description, permissions) VALUES ($1, 'Nazwa własna', 'Opis własny', $2)`,
      [key, JSON.stringify(permissions)]
    );
  }

  async function rolePermissions(): Promise<Record<string, unknown>> {
    const rows = await source.query(`SELECT name, permissions FROM roles`);
    return Object.fromEntries(rows.map((row: any) => [row.name, row.permissions]));
  }

  async function groups(): Promise<Record<string, any>> {
    const rows = await source.query(`SELECT key, name, description, permissions FROM function_groups`);
    return Object.fromEntries(rows.map(({ key, ...rest }: any) => [key, rest]));
  }

  async function seedExistingData() {
    await insertRole('management_board', {});
    await insertRole('manager', { realization: {}, contracts: { read: true } });
    await insertRole('coordinator', { realization: { plan: true } });
    await insertRole('worker', { realization: { read: false, own: true } });
    await insertRole('viewer', { all: true });
    await insertRole('custom', { realization: { plan: true } });
    await insertGroup('TECHNICAL_REVIEW', { realization: { read: true, report: true }, contracts: { read: true } });
  }

  it('jest na liście migracji', () => {
    expect(AppDataSource.options.migrations).toContain(CreateRealizationOrders1798632000000);
  });

  it('tworzy tabele i dane domyślne oraz pilnuje tolerancji GPS', async () => {
    await prepareSchema();
    await run('up');

    const settings = await source.query(`SELECT * FROM realization_type_settings`);
    expect(settings).toHaveLength(13);
    const byType = Object.fromEntries(settings.map((row: any) => [row.system_type, row]));
    for (const type of ['OTK', 'LAN']) {
      expect(byType[type]).toMatchObject({ linear_object: true, gps_tolerance_m: null });
    }
    expect(byType.SERWIS.excluded).toBe(true);

    await expect(source.query(
      `INSERT INTO realization_type_settings (system_type, requires_prefabrication, linear_object, gps_tolerance_m) VALUES ('TEST', FALSE, FALSE, NULL)`
    )).rejects.toThrow(/chk_realization_type_settings_tolerance/);
  });

  it('pozwala mieć zadanie tylko w jednym zleceniu do czasu usunięcia', async () => {
    await prepareSchema();
    await run('up');
    await source.query(`INSERT INTO contracts (id) VALUES (1)`);
    await source.query(`INSERT INTO tasks (id) VALUES (1)`);
    await source.query(`INSERT INTO realization_orders (id, order_number, contract_id, title) VALUES (1, 'ORD-001', 1, 'Test')`);
    const insertTask = () => source.query(`INSERT INTO realization_order_tasks (order_id, task_id) VALUES (1, 1)`);

    await insertTask();
    await expect(insertTask()).rejects.toThrow(/uq_realization_order_tasks_task/);

    await source.query(`UPDATE realization_order_tasks SET status = 'REMOVED', removed_at = now()`);
    await insertTask();
  });

  it('dodaje uprawnienia ról i funkcji bez naruszania pozostałych wpisów', async () => {
    await prepareSchema();
    await seedExistingData();
    await run('up');

    expect(await rolePermissions()).toEqual({
      management_board: { realization: { read: true, report: true } },
      manager: {
        realization: { read: true, plan: true, verifyTime: true, settings: true, report: true },
        contracts: { read: true },
      },
      coordinator: { realization: { read: true, plan: true, report: true } },
      worker: { realization: { read: true, execute: true, own: true } },
      viewer: { all: true },
      custom: { realization: { plan: true } },
    });
    const added = { realization: { read: true, verifyTime: true } };
    const result = await groups();
    expect(result.REALIZATION_QA.permissions).toEqual(added);
    expect(result.SITE_MANAGERS.permissions).toEqual(added);
    expect(result.TECHNICAL_REVIEW).toEqual({
      name: 'Nazwa własna',
      description: 'Opis własny',
      permissions: { realization: { read: true, verifyTime: true, report: true }, contracts: { read: true } },
    });
  });

  it('down przywraca stan sprzed up, także po dwukrotnym up', async () => {
    await prepareSchema();
    await seedExistingData();
    const rolesBefore = await rolePermissions();
    const groupsBefore = await groups();

    await run('up');
    const rolesAfter = await rolePermissions();
    const groupsAfter = await groups();
    await run('up');
    expect(await rolePermissions()).toEqual(rolesAfter);
    expect(await groups()).toEqual(groupsAfter);
    expect(await source.query(`SELECT * FROM realization_type_settings`)).toHaveLength(13);

    await run('down');

    expect(await rolePermissions()).toEqual(rolesBefore);
    expect(await groups()).toEqual(groupsBefore);
    for (const relation of [
      'realization_orders', 'realization_order_tasks', 'realization_type_settings',
      'realization_order_seq', 'realization_migration_grants',
    ]) {
      const [row] = await source.query(`SELECT to_regclass($1) AS name`, [`${schema}.${relation}`]);
      expect({ relation, name: row.name }).toEqual({ relation, name: null });
    }
  });

  it('down zachowuje zmiany wprowadzone po migracji', async () => {
    await prepareSchema();
    await insertRole('manager', {});
    await insertGroup('SITE_MANAGERS', {});
    await run('up');

    // Administrator wyłącza jedną z dodanych akcji i dopisuje własną.
    await source.query(
      `UPDATE roles SET permissions = '{"realization":{"read":true,"plan":false,"own":true}}' WHERE name = 'manager'`
    );
    await source.query(`INSERT INTO users (id) VALUES (1)`);
    await source.query(
      `INSERT INTO user_function_groups (user_id, function_group_id) SELECT 1, id FROM function_groups WHERE key = 'REALIZATION_QA'`
    );
    await source.query(
      `UPDATE function_groups SET permissions = permissions || '{"contracts":{"read":true}}' WHERE key = 'TECHNICAL_REVIEW'`
    );

    await run('down');

    expect(await rolePermissions()).toEqual({ manager: { realization: { plan: false, own: true } } });
    const result = await groups();
    // Utworzona przez up, ale ma członka: zostaje bez dodanych akcji.
    expect(result.REALIZATION_QA.permissions).toEqual({});
    // Utworzona przez up, ale ma własne uprawnienia.
    expect(result.TECHNICAL_REVIEW.permissions).toEqual({ contracts: { read: true } });
    // Istniała przed up: nie jest kasowana.
    expect(result.SITE_MANAGERS.permissions).toEqual({});
  });
});
