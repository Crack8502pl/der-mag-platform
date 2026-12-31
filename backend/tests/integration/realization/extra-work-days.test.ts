import { AppDataSource } from '../../../src/config/database';
import { CreateRealizationExtraWorkDays1798632000005 } from '../../../src/migrations/20261231_create_realization_extra_work_days';
import { DomainEventBus, type DomainEvent } from '../../../src/modules/events/DomainEventBus';
import type { RealizationActor } from '../../../src/modules/realization/contracts';
import { RealizationError } from '../../../src/modules/realization/errors';
import { ExtraWorkDayService } from '../../../src/modules/realization/services/ExtraWorkDayService';
import { RealizationOrderService } from '../../../src/modules/realization/services/RealizationOrderService';
import { ScheduleService } from '../../../src/modules/realization/services/ScheduleService';
import { createTestDb, describePostgres, type TestDb } from './realizationTestDb';

describePostgres('Święta i dodatkowe dni pracy (R-27d)', () => {
  let testDb: TestDb;
  let bus: DomainEventBus;
  let service: ExtraWorkDayService;
  let orderId: number;
  let today: Date;
  const planner: RealizationActor = { id: 1, permissions: { realization: { plan: true } } };
  const manager: RealizationActor = { id: 2, permissions: { realization: { plan: true } } };
  const admin: RealizationActor = { id: 3, permissions: { all: true } };
  const reason = 'Awaria centrali na obiekcie';

  beforeAll(async () => {
    testDb = await createTestDb('realization_extra_days');
  });

  beforeEach(async () => {
    await testDb.reset();
    await sql(`INSERT INTO users (id, first_name, last_name) VALUES
      (1, 'Anna', 'Planista'), (2, 'Piotr', 'Kierownik'), (3, 'Adam', 'Admin'), (4, 'Jan', 'Monter')`);
    await sql(`INSERT INTO contracts (id, contract_number, custom_name, project_manager_id)
      VALUES (1, 'R0000001_A', 'Kontrakt testowy', 2)`);
    await sql(`INSERT INTO brigades (id, code, name, active) VALUES (1, 'WA1', 'Brygada pierwsza', TRUE)`);
    await sql(`INSERT INTO brigade_members (id, brigade_id, user_id, active, valid_from, valid_to, "workDays")
      VALUES (1, 1, 4, TRUE, '2026-01-01', NULL, '[1,2,3,4,5]')`);
    bus = new DomainEventBus();
    today = new Date('2026-12-28T12:00:00+01:00');
    service = new ExtraWorkDayService(testDb.source, bus, () => today);
    orderId = (await new RealizationOrderService(testDb.source, bus)
      .create({ contractId: 1, title: 'Zlecenie testowe' }, planner)).id;
  });

  afterAll(async () => {
    await testDb.destroy();
  });

  function sql(query: string, parameters?: unknown[]) {
    return testDb.source.query(query, parameters);
  }

  const add = (date: string, actor = planner, extra: Record<string, unknown> = {}) =>
    service.add(orderId, { brigadeMemberId: 1, date, ...extra }, actor);

  async function expectError(promise: Promise<unknown>, code: string, status: number) {
    const error = await promise.then(() => null, (failure: unknown) => failure);
    expect(error).toBeInstanceOf(RealizationError);
    expect(error).toMatchObject({ code, status });
  }

  it('migracja jest na liście i down usuwa tabelę', async () => {
    expect(AppDataSource.options.migrations).toContain(CreateRealizationExtraWorkDays1798632000005);
    const migration = new CreateRealizationExtraWorkDays1798632000005();
    const runner = testDb.source.createQueryRunner();
    try {
      await migration.up(runner);
      await migration.down(runner);
      expect(await runner.hasTable(`${testDb.schema}.realization_extra_work_days`)).toBe(false);
    } finally {
      await runner.release();
    }
  });

  it.each([
    ['2027-01-02', '2026-12-29T23:59:00+01:00', '2026-12-30T00:00:00+01:00'],
    ['2027-01-09', '2027-01-06T23:59:00+01:00', '2027-01-07T00:00:00+01:00'],
    ['2027-01-06', '2027-01-03T23:59:00+01:00', '2027-01-04T00:00:00+01:00'],
  ])('termin dla %s: ostatni dzień w terminie i pierwszy po terminie', async (date, lastInTime, firstLate) => {
    today = new Date(lastInTime);
    const inTime = await add(date);
    expect(inTime).toMatchObject({ late: false, reason: null, date });

    today = new Date(firstLate);
    await expectError(service.remove(inTime.id, { reason }, planner), 'FORBIDDEN', 403);
  });

  it('po terminie: planista 403, kierownik bez opisu 400, z opisem late = true; admin też może', async () => {
    today = new Date('2026-12-30T08:00:00+01:00');

    await expectError(add('2027-01-02', planner, { reason }), 'FORBIDDEN', 403);
    await expectError(add('2027-01-02', manager), 'VALIDATION_FAILED', 400);
    await expectError(add('2027-01-02', manager, { reason: 'za krótki' }), 'VALIDATION_FAILED', 400);
    await expect(add('2027-01-02', manager, { reason })).resolves.toMatchObject({
      late: true, reason, memberName: 'Jan Monter', createdByName: 'Piotr Kierownik',
    });
    await expect(add('2027-01-03', admin, { reason })).resolves.toMatchObject({ late: true });
  });

  it('odrzuca dzień roboczy, przeszłość, złą datę i osobę spoza brygady w tym dniu', async () => {
    for (const date of ['2027-01-04', '2026-12-27', '2027-02-30', '2027-1-2']) {
      await expectError(add(date), 'VALIDATION_FAILED', 400);
    }
    await sql(`UPDATE brigade_members SET valid_to = '2027-01-01'`);
    await expectError(add('2027-01-02'), 'VALIDATION_FAILED', 400);
    expect(await service.listForOrder(orderId)).toEqual([]);
  });

  it('kandydaci: tylko aktywni członkowie aktywnych brygad z niezakończoną przynależnością', async () => {
    await sql(`INSERT INTO brigades (id, code, name, active) VALUES (2, 'WA2', 'Brygada wyłączona', FALSE)`);
    await sql(`INSERT INTO brigade_members (id, brigade_id, user_id, active, valid_from, valid_to, "workDays")
      VALUES (2, 1, 1, FALSE, '2026-01-01', NULL, '[1]'),
             (3, 1, 2, TRUE, '2026-01-01', '2026-12-27', '[1]'),
             (4, 2, 3, TRUE, '2026-01-01', NULL, '[1]'),
             (5, 1, 3, TRUE, '2027-02-01', '2027-03-01', '[1]')`);

    expect(await service.listCandidates(orderId)).toEqual([
      { brigadeMemberId: 5, firstName: 'Adam', lastName: 'Admin', brigadeId: 1, brigadeName: 'Brygada pierwsza' },
      { brigadeMemberId: 1, firstName: 'Jan', lastName: 'Monter', brigadeId: 1, brigadeName: 'Brygada pierwsza' },
    ]);
    await expectError(service.listCandidates(orderId + 1000), 'NOT_FOUND', 404);
  });

  it('duplikat daje 409, a wycofanie zostawia wiersz i pozwala dodać ponownie', async () => {
    const first = await add('2027-01-09');
    await expectError(add('2027-01-09'), 'CONFLICT', 409);

    const removed = await service.remove(first.id, {}, planner);

    expect(removed).toMatchObject({ id: first.id, removedById: 1, removalLate: false, removalReason: null });
    expect(removed.removedAt).not.toBeNull();
    await expectError(service.remove(first.id, {}, planner), 'CONFLICT', 409);
    await expect(add('2027-01-09')).resolves.toMatchObject({ removedAt: null });
    expect(await service.listForOrder(orderId)).toHaveLength(2);
  });

  it('każde dodanie i wycofanie ma audyt i zdarzenie', async () => {
    const seen: DomainEvent[] = [];
    bus.subscribe('REALIZATION_EXTRA_DAY_CHANGED', event => { seen.push(event); });

    const day = await add('2027-01-09');
    await service.remove(day.id, { reason }, planner);

    const rows = await sql(`SELECT details FROM audit_logs WHERE event_type = 'REALIZATION_EXTRA_DAY_CHANGED' ORDER BY id`);
    const base = { targetType: 'realization_schedule', orderId, extraDayId: day.id, date: '2027-01-09', late: false };
    expect(rows.map((row: { details: unknown }) => row.details)).toEqual([
      { ...base, action: 'add', reason: null },
      { ...base, action: 'remove', reason },
    ]);
    expect(seen.map(event => event.payload.action)).toEqual(['add', 'remove']);
  });

  it('raport po terminie zawiera dodania i wycofania oraz liczbę na osobę dodającą', async () => {
    await add('2027-01-09');
    today = new Date('2026-12-30T08:00:00+01:00');
    const first = await add('2027-01-02', manager, { reason });
    await add('2027-01-03', manager, { reason });
    await service.remove(first.id, { reason }, admin);

    const report = await service.lateReport({ from: '2027-01-01', to: '2027-01-31' });

    expect(report.events.map(event => [event.action, event.date, event.userName])).toEqual(expect.arrayContaining([
      ['add', '2027-01-02', 'Piotr Kierownik'],
      ['add', '2027-01-03', 'Piotr Kierownik'],
      ['remove', '2027-01-02', 'Adam Admin'],
    ]));
    expect(report.events).toHaveLength(3);
    expect(report.counts).toEqual([{ userId: 2, userName: 'Piotr Kierownik', count: 2 }]);
    expect(await service.lateReport({ from: '2027-02-01', to: '2027-02-28' })).toEqual({ events: [], counts: [] });
  });

  it('daysWithoutMembers: święto i weekend bez dodatkowego dnia; dodany i wycofany dzień', async () => {
    const schedule = new ScheduleService(testDb.source, bus);
    const created = await schedule.create(orderId, {
      brigadeId: 1, startsAt: '2027-01-05T00:00:00+01:00', endsAt: '2027-01-10T00:00:00+01:00',
    }, planner);
    const days = async () => (await schedule.listForOrder(orderId))[0].daysWithoutMembers;

    // 06.01 to święto w środę; koniec o północy nie obejmuje niedzieli.
    expect(created.daysWithoutMembers).toEqual(['2027-01-06', '2027-01-09']);
    const extra = await add('2027-01-09');
    expect(await days()).toEqual(['2027-01-06']);
    await service.remove(extra.id, {}, planner);
    expect(await days()).toEqual(['2027-01-06', '2027-01-09']);
    await sql(`UPDATE brigade_members SET active = FALSE`);
    expect(await days()).toEqual(['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09']);
  });
});
