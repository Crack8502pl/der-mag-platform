import { AppDataSource } from '../../../src/config/database';
import { CreateRealizationSchedule1798632000001 } from '../../../src/migrations/20261230_create_realization_schedule';
import { createTestDb, describePostgres, TestDb } from './realizationTestDb';

describePostgres('Migracja R-25: harmonogram brygad', () => {
  let testDb: TestDb;
  const migration = new CreateRealizationSchedule1798632000001();
  const startsAt = new Date('2027-01-10T08:00:00Z');
  const endsAt = new Date('2027-01-10T16:00:00Z');

  beforeAll(async () => {
    testDb = await createTestDb('realization_schedule_migration_test');
  }, 30000);

  beforeEach(async () => {
    await testDb.reset();
    await testDb.source.query(`INSERT INTO tasks (id) VALUES (1)`);
    await testDb.source.query(`INSERT INTO contracts (id) VALUES (1)`);
    await testDb.source.query(`INSERT INTO brigades (id, code, name, active) VALUES (1, 'B1', 'Brygada 1', TRUE)`);
    await testDb.source.query(
      `INSERT INTO realization_orders (id, order_number, contract_id, title) VALUES (1, 'ORD-001', 1, 'Test')`
    );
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

  async function tableExists(): Promise<string | null> {
    const [row] = await testDb.source.query(`SELECT to_regclass($1) AS name`, [`${testDb.schema}.realization_schedule_entries`]);
    return row.name;
  }

  const insertEntry = (start: Date, end: Date) => testDb.source.query(
    `INSERT INTO realization_schedule_entries (order_id, brigade_id, starts_at, ends_at) VALUES (1, 1, $1, $2) RETURNING id`,
    [start, end]
  );

  it('jest na liście migracji', () => {
    expect(AppDataSource.options.migrations).toContain(CreateRealizationSchedule1798632000001);
  });

  it('tworzy tabelę wpisów harmonogramu', async () => {
    expect(await tableExists()).not.toBeNull();
  });

  it('odrzuca wpis, którego koniec nie jest po początku', async () => {
    await expect(insertEntry(endsAt, startsAt)).rejects.toThrow(/chk_realization_schedule_range/);
    await expect(insertEntry(startsAt, startsAt)).rejects.toThrow(/chk_realization_schedule_range/);
  });

  it('odrzuca wpis dłuższy niż 14 dni', async () => {
    const end = new Date(startsAt.getTime() + 15 * 24 * 60 * 60 * 1000);
    await expect(insertEntry(startsAt, end)).rejects.toThrow(/chk_realization_schedule_range/);
  });

  it('akceptuje wpis dokładnie 14-dniowy', async () => {
    const end = new Date(startsAt.getTime() + 14 * 24 * 60 * 60 * 1000);
    await expect(insertEntry(startsAt, end)).resolves.toHaveLength(1);
  });

  it('pozwala wykonać up dwa razy bez utraty danych', async () => {
    await insertEntry(startsAt, endsAt);
    await run('up');
    expect(await testDb.source.query(`SELECT * FROM realization_schedule_entries`)).toHaveLength(1);
  });

  it('down usuwa tabelę, a ponowne up ją tworzy', async () => {
    await run('down');
    expect(await tableExists()).toBeNull();

    await run('up');
    expect(await tableExists()).not.toBeNull();
  });
});
