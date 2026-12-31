import { AppDataSource } from '../../../src/config/database';
import { CreateRealizationShortages1798632000004 } from '../../../src/migrations/20261230_create_realization_shortages';
import { createTestDb, describePostgres, TestDb } from './realizationTestDb';

describePostgres('Migracja R-13b: braki z magazynu', () => {
  let testDb: TestDb;
  const migration = new CreateRealizationShortages1798632000004();

  beforeAll(async () => {
    testDb = await createTestDb('realization_shortages_test');
  }, 30000);

  beforeEach(async () => {
    await testDb.reset();
    await testDb.source.query(`INSERT INTO tasks (id) VALUES (1)`);
  });

  afterAll(async () => {
    await testDb?.destroy();
  });

  async function run(operation: 'up' | 'down') {
    const runner = testDb.source.createQueryRunner();
    try {
      await migration[operation](runner);
    } finally {
      await runner.release();
    }
  }

  async function tableNames(): Promise<(string | null)[]> {
    const names: (string | null)[] = [];
    for (const table of ['realization_shortages', 'realization_shortage_tasks']) {
      const [row] = await testDb.source.query(`SELECT to_regclass($1) AS name`, [`${testDb.schema}.${table}`]);
      names.push(row.name);
    }
    return names;
  }

  const insertShortage = (reason = 'Zamiennik uzgodniony') => testDb.source.query(
    `INSERT INTO realization_shortages (completion_item_id, material_name, accept_reason) VALUES (1, 'Kabel', $1) RETURNING id`,
    [reason]
  );

  it('jest na liście migracji', () => {
    expect(AppDataSource.options.migrations).toContain(CreateRealizationShortages1798632000004);
  });

  it('tworzy obie tabele', async () => {
    for (const name of await tableNames()) expect(name).not.toBeNull();
  });

  it('pozwala zaakceptować pozycję kompletacji tylko raz', async () => {
    await insertShortage();
    await expect(insertShortage()).rejects.toThrow(/uq_realization_shortages_item/);
  });

  it('pozwala przypisać zadanie do braku tylko raz', async () => {
    const [shortage] = await insertShortage();
    const insertTask = () => testDb.source.query(
      `INSERT INTO realization_shortage_tasks (shortage_id, task_id) VALUES ($1, 1)`, [shortage.id]
    );

    await insertTask();
    await expect(insertTask()).rejects.toThrow(/uq_realization_shortage_tasks/);
  });

  it('wymaga powodu o długości co najmniej 10 znaków bez skrajnych spacji', async () => {
    await expect(insertShortage('   krótki   ')).rejects.toThrow(/chk_realization_shortages_reason/);
  });

  it('pozwala wykonać up dwa razy bez utraty danych', async () => {
    await insertShortage();
    await run('up');
    expect(await testDb.source.query(`SELECT * FROM realization_shortages`)).toHaveLength(1);
  });

  it('down usuwa tabele, a ponowne up je tworzy', async () => {
    await run('down');
    expect(await tableNames()).toEqual([null, null]);

    await run('up');
    for (const name of await tableNames()) expect(name).not.toBeNull();
  });
});
