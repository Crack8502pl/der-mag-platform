import { createTestDb, describePostgres, type TestDb } from './realizationTestDb';
import { DomainEventBus, type DomainEvent } from '../../../src/modules/events/DomainEventBus';
import { OrderTaskService } from '../../../src/modules/realization/services/OrderTaskService';
import { RealizationOrderService } from '../../../src/modules/realization/services/RealizationOrderService';
import { ScheduleService } from '../../../src/modules/realization/services/ScheduleService';
import { RealizationError } from '../../../src/modules/realization/errors';
import type { RealizationActor } from '../../../src/modules/realization/contracts';

describePostgres('Harmonogram prac brygad (R-27a)', () => {
  let testDb: TestDb;
  let bus: DomainEventBus;
  let service: ScheduleService;
  let orders: RealizationOrderService;
  let tasks: OrderTaskService;
  let orderId: number;
  const actor: RealizationActor = { id: 1, permissions: { realization: { plan: true } } };

  beforeAll(async () => {
    testDb = await createTestDb('realization_schedule_service');
  });

  beforeEach(async () => {
    await testDb.reset();
    await sql(`INSERT INTO users (id) VALUES (1)`);
    await sql(`INSERT INTO contracts (id, contract_number, custom_name) VALUES (1, 'R0000001_A', 'Kontrakt testowy')`);
    await sql(`INSERT INTO task_types (id, code) VALUES (1, 'SMW')`);
    await sql(`INSERT INTO subsystems (id, system_type) VALUES (1, 'SMW')`);
    await sql(`INSERT INTO tasks (id, task_number, contract_id, task_type_id, subsystem_id) VALUES
      (1, 'Z00010126', 1, 1, 1), (2, 'Z00020126', 1, 1, 1)`);
    await sql(`INSERT INTO brigades (id, code, name, active) VALUES
      (1, 'WA1', 'Brygada pierwsza', TRUE), (2, 'WA2', 'Brygada druga', TRUE), (3, 'WA3', 'Brygada dawna', FALSE)`);
    bus = new DomainEventBus();
    service = new ScheduleService(testDb.source, bus);
    orders = new RealizationOrderService(testDb.source, bus);
    tasks = new OrderTaskService(testDb.source, bus);
    orderId = (await createOrder()).id;
  });

  afterAll(async () => {
    await testDb.destroy();
  });

  function sql(query: string, parameters?: unknown[]) {
    return testDb.source.query(query, parameters);
  }

  function createOrder() {
    return orders.create({ contractId: 1, title: 'Zlecenie testowe' }, actor);
  }

  function entry(from: string, to: string, extra: Record<string, unknown> = {}) {
    return { brigadeId: 1, startsAt: from, endsAt: to, ...extra };
  }

  const morning = () => entry('2027-01-05T08:00:00+01:00', '2027-01-05T12:00:00+01:00');

  async function expectError(promise: Promise<unknown>, code: string, status: number, message?: string) {
    const error = await promise.then(() => null, (failure: unknown) => failure);
    expect(error).toBeInstanceOf(RealizationError);
    expect(error).toMatchObject({ code, status, ...(message ? { message } : {}) });
  }

  async function audits(): Promise<Array<Record<string, unknown>>> {
    const rows = await sql(`SELECT details FROM audit_logs WHERE event_type = 'REALIZATION_SCHEDULE_CHANGED' ORDER BY id`);
    return rows.map((row: { details: Record<string, unknown> }) => row.details);
  }

  const range = (brigadeId?: number) => service.listForRange({
    brigadeId,
    from: new Date('2027-01-01T00:00:00+01:00'),
    to: new Date('2027-02-01T00:00:00+01:00'),
  });

  it('utworzony wpis jest widoczny na liście zlecenia i w zakresie dat', async () => {
    const [orderTask] = await tasks.addTasks(orderId, [1], actor);

    const created = await service.create(orderId, { ...morning(), orderTaskId: orderTask.id, note: '  Wejście od bramy  ' }, actor);

    expect(created).toEqual({
      id: created.id,
      orderId,
      orderNumber: expect.stringMatching(/^RZ-/),
      orderTaskId: orderTask.id,
      taskNumber: 'Z00010126',
      brigadeId: 1,
      brigadeName: 'Brygada pierwsza',
      brigadeCode: 'WA1',
      startsAt: '2027-01-05T07:00:00.000Z',
      endsAt: '2027-01-05T11:00:00.000Z',
      note: 'Wejście od bramy',
      conflicts: [],
      inactive: false,
      archived: false,
      daysWithoutMembers: ['2027-01-05'],
    });
    expect(await service.listForOrder(orderId)).toEqual([created]);
    expect(await range(1)).toEqual([created]);
    expect(await range(2)).toEqual([]);
  });

  it('nakładający się wpis tej samej brygady zapisuje się i zwraca konflikt, także z innego zlecenia', async () => {
    const otherOrderId = (await createOrder()).id;
    const first = await service.create(otherOrderId, morning(), actor);

    const second = await service.create(orderId, entry('2027-01-05T11:00:00+01:00', '2027-01-05T15:00:00+01:00'), actor);
    const otherBrigade = await service.create(orderId, { ...morning(), brigadeId: 2 }, actor);

    expect(second.conflicts).toEqual([first.id]);
    expect(otherBrigade.conflicts).toEqual([]);
    expect((await service.listForOrder(otherOrderId))[0].conflicts).toEqual([second.id]);
  });

  it('wpisy stykające się końcem i początkiem nie są konfliktem', async () => {
    await service.create(orderId, morning(), actor);

    const next = await service.create(orderId, entry('2027-01-05T12:00:00+01:00', '2027-01-05T16:00:00+01:00'), actor);

    expect(next.conflicts).toEqual([]);
  });

  it('odrzuca nieaktywną i nieistniejącą brygadę', async () => {
    await expectError(service.create(orderId, { ...morning(), brigadeId: 3 }, actor), 'VALIDATION_FAILED', 400, 'Brygada nieaktywna');
    await expectError(service.create(orderId, { ...morning(), brigadeId: 99 }, actor), 'NOT_FOUND', 404);
    expect(await audits()).toEqual([]);
  });

  it('odrzuca zadanie z innego zlecenia i zadanie usunięte', async () => {
    const otherOrderId = (await createOrder()).id;
    const [foreign] = await tasks.addTasks(otherOrderId, [1], actor);
    const [removed] = await tasks.addTasks(orderId, [2], actor);
    await tasks.removeTask(removed.id, 'Zadanie przeniesione na inny termin', actor);

    await expectError(service.create(orderId, { ...morning(), orderTaskId: foreign.id }, actor), 'VALIDATION_FAILED', 400);
    await expectError(service.create(orderId, { ...morning(), orderTaskId: removed.id }, actor), 'VALIDATION_FAILED', 400);
    expect(await service.listForOrder(orderId)).toEqual([]);
  });

  it('sprawdza daty: format, kolejność i najwyżej 14 dni', async () => {
    const bad = [
      entry('2027-01-05', '2027-01-06T12:00:00+01:00'),
      entry('2027-01-05T08:00:00', '2027-01-05T12:00:00'),
      entry('2027-01-05T08:00:00+01:00', '2027-01-05T08:00:00+01:00'),
      entry('2027-01-01T08:00:00+01:00', '2027-01-15T08:01:00+01:00'),
    ];
    for (const input of bad) {
      await expectError(service.create(orderId, input, actor), 'VALIDATION_FAILED', 400);
    }
    await expect(service.create(orderId, entry('2027-01-01T08:00:00+01:00', '2027-01-15T08:00:00+01:00'), actor))
      .resolves.toMatchObject({ orderId });
  });

  it('zakres obejmuje najwyżej 62 dni kalendarzowe w Warszawie, także przez zmianę czasu', async () => {
    const list = (from: string, to: string) => service.listForRange({ from: new Date(from), to: new Date(to) });

    // 62 dni i 1 godzina (zmiana czasu w październiku).
    await expect(list('2027-10-01T00:00:00+02:00', '2027-12-02T00:00:00+01:00')).resolves.toEqual([]);
    await expectError(list('2027-10-01T00:00:00+02:00', '2027-12-03T00:00:00+01:00'), 'VALIDATION_FAILED', 400);
    await expectError(list('2027-10-01T00:00:00+02:00', '2027-10-01T00:00:00+02:00'), 'VALIDATION_FAILED', 400);
  });

  it('zmienia wpis i przelicza konflikty', async () => {
    const first = await service.create(orderId, morning(), actor);
    const second = await service.create(orderId, { ...morning(), brigadeId: 2, note: 'Notatka' }, actor);

    const updated = await service.update(second.id, morning(), actor);

    expect(updated).toMatchObject({ id: second.id, brigadeId: 1, note: null, conflicts: [first.id] });
  });

  it('usunięty wpis znika z list, a wiersz zostaje z deleted_at', async () => {
    const first = await service.create(orderId, morning(), actor);
    const second = await service.create(orderId, morning(), actor);

    await service.remove(first.id, actor);

    expect((await service.listForOrder(orderId)).map(item => [item.id, item.conflicts])).toEqual([[second.id, []]]);
    expect((await range()).map(item => item.id)).toEqual([second.id]);
    const [row] = await sql(`SELECT deleted_at, deleted_by_id FROM realization_schedule_entries WHERE id = $1`, [first.id]);
    expect(row.deleted_at).toBeInstanceOf(Date);
    expect(row.deleted_by_id).toBe(1);
    await expectError(service.remove(first.id, actor), 'NOT_FOUND', 404);
    await expectError(service.update(first.id, morning(), actor), 'NOT_FOUND', 404);
  });

  it('D-2: usunięte zadanie i anulowane zlecenie zostają w historii bez konfliktów', async () => {
    const [orderTask] = await tasks.addTasks(orderId, [1], actor);
    const onTask = await service.create(orderId, { ...morning(), orderTaskId: orderTask.id }, actor);
    const cancelledOrderId = (await createOrder()).id;
    const onCancelled = await service.create(cancelledOrderId, morning(), actor);
    const activeOrderId = (await createOrder()).id;
    const active = await service.create(activeOrderId, morning(), actor);
    await tasks.removeTask(orderTask.id, 'Zadanie przeniesione na inny termin', actor);
    await orders.cancel(cancelledOrderId, 'Kontrakt został wstrzymany', actor);

    expect(await range()).toEqual([expect.objectContaining({ id: active.id, conflicts: [], inactive: false })]);
    expect(await service.listForOrder(orderId)).toEqual([
      expect.objectContaining({ id: onTask.id, inactive: true, conflicts: [] }),
    ]);
    expect(await service.listForOrder(cancelledOrderId)).toEqual([
      expect.objectContaining({ id: onCancelled.id, inactive: true, conflicts: [] }),
    ]);
    await expectError(service.update(onTask.id, morning(), actor), 'CONFLICT', 409);
    await expectError(service.remove(onTask.id, actor), 'CONFLICT', 409);
    await expectError(service.remove(onCancelled.id, actor), 'CONFLICT', 409);
    await expectError(service.create(cancelledOrderId, morning(), actor), 'CONFLICT', 409);
  });

  it('D-4: wpis nieaktywnej brygady jest archiwalny i tylko do odczytu', async () => {
    const created = await service.create(orderId, morning(), actor);
    await sql(`UPDATE brigades SET active = FALSE WHERE id = 1`);
    const message = 'Wpis archiwalny – brygada jest nieaktywna.';

    expect(await service.listForOrder(orderId)).toEqual([expect.objectContaining({ id: created.id, archived: true })]);
    expect(await range()).toEqual([expect.objectContaining({ id: created.id, archived: true })]);
    await expectError(service.update(created.id, { ...morning(), brigadeId: 2 }, actor), 'CONFLICT', 409, message);
    await expectError(service.remove(created.id, actor), 'CONFLICT', 409, message);
  });

  it('nieistniejące zlecenie daje 404', async () => {
    await expectError(service.listForOrder(999), 'NOT_FOUND', 404);
    await expectError(service.create(999, morning(), actor), 'NOT_FOUND', 404);
  });

  it('każda zmiana ma audyt i zdarzenie', async () => {
    const seen: DomainEvent[] = [];
    bus.subscribe('REALIZATION_SCHEDULE_CHANGED', event => { seen.push(event); });

    const created = await service.create(orderId, morning(), actor);
    await service.update(created.id, { ...morning(), brigadeId: 2 }, actor);
    await service.remove(created.id, actor);

    const before = {
      orderTaskId: null,
      brigadeId: 1,
      startsAt: '2027-01-05T07:00:00.000Z',
      endsAt: '2027-01-05T11:00:00.000Z',
      note: null,
    };
    const after = { ...before, brigadeId: 2 };
    const base = { targetType: 'realization_schedule', orderId, entryId: created.id };
    expect(await audits()).toEqual([
      { ...base, action: 'create', after: before },
      { ...base, action: 'update', before, after },
      { ...base, action: 'delete', before: after },
    ]);
    expect(seen.map(event => [event.subject.id, event.payload.action])).toEqual([
      [created.id, 'create'], [created.id, 'update'], [created.id, 'delete'],
    ]);
  });
});
