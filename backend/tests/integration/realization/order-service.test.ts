import { createTestDb, describePostgres, type TestDb } from './realizationTestDb';
import { DomainEventBus, type DomainEvent } from '../../../src/modules/events/DomainEventBus';
import { RealizationOrderService } from '../../../src/modules/realization/services/RealizationOrderService';
import { RealizationError } from '../../../src/modules/realization/errors';
import type { RealizationActor } from '../../../src/modules/realization/contracts';

describePostgres('Serwis zleceń realizacji (R-09)', () => {
  let testDb: TestDb;
  let bus: DomainEventBus;
  let service: RealizationOrderService;
  const actor: RealizationActor = { id: 1, permissions: { realization: { plan: true } } };

  beforeAll(async () => {
    testDb = await createTestDb('realization_order_service');
  });

  beforeEach(async () => {
    await testDb.reset();
    await testDb.source.query(`INSERT INTO users (id) VALUES (1)`);
    await testDb.source.query(`INSERT INTO contracts (id, contract_number, custom_name) VALUES
      (1, 'R0000001_A', 'Kontrakt testowy'), (2, 'R0000002_B', 'Kontrakt drugi')`);
    await testDb.source.query(`INSERT INTO tasks (id) VALUES (1), (2)`);
    bus = new DomainEventBus();
    service = new RealizationOrderService(testDb.source, bus);
  });

  afterAll(async () => {
    await testDb.destroy();
  });

  async function expectError(promise: Promise<unknown>, code: string, status: number, message?: string) {
    const error = await promise.then(() => null, (reason: unknown) => reason);
    expect(error).toBeInstanceOf(RealizationError);
    expect(error).toMatchObject({ code, status });
    if (message !== undefined) {
      expect((error as RealizationError).message).toBe(message);
    }
  }

  async function countRows(table: string): Promise<number> {
    const rows = await testDb.source.query(`SELECT COUNT(*)::int AS n FROM ${table}`);
    return rows[0].n;
  }

  async function auditDetails(eventType: string): Promise<Array<Record<string, unknown>>> {
    const rows = await testDb.source.query(
      `SELECT details FROM audit_logs WHERE event_type = $1 ORDER BY id`,
      [eventType],
    );
    return rows.map((row: { details: Record<string, unknown> }) => row.details);
  }

  async function createOrder(contractId = 1, title = 'Zlecenie testowe') {
    return service.create({ contractId, title }, actor);
  }

  it('tworzy zlecenie z numerem RZ-RRRR-NNNNN i wpisem audytu z orderId', async () => {
    const order = await createOrder();

    expect(order.orderNumber).toMatch(/^RZ-\d{4}-\d{5}$/);
    expect(order.orderNumber.endsWith('-00001')).toBe(true);
    expect(order.status).toBe('PLANNED');

    const details = await auditDetails('REALIZATION_ORDER_CREATED');
    expect(details).toHaveLength(1);
    expect(details[0].orderId).toBe(order.id);
    expect(details[0].targetType).toBe('realization_order');
  });

  it('publikuje zdarzenie dopiero po zatwierdzeniu transakcji', async () => {
    const seen: DomainEvent[] = [];
    let committedCount = -1;
    bus.subscribe('REALIZATION_ORDER_CREATED', async event => {
      committedCount = await countRows('realization_orders');
      seen.push(event);
    });

    const order = await createOrder();

    expect(committedCount).toBe(1);
    expect(seen).toHaveLength(1);
    expect(seen[0].subject).toEqual({ type: 'REALIZATION_ORDER', id: order.id });
    expect(seen[0].actorId).toBe(actor.id);
  });

  it('przy błędzie walidacji nie zapisuje zlecenia, audytu ani zdarzenia', async () => {
    const seen: DomainEvent[] = [];
    bus.subscribe('REALIZATION_ORDER_CREATED', event => { seen.push(event); });

    await expectError(
      service.create({ contractId: 1, title: 'ab' }, actor),
      'VALIDATION_FAILED',
      400,
    );

    expect(await countRows('realization_orders')).toBe(0);
    expect(await auditDetails('REALIZATION_ORDER_CREATED')).toHaveLength(0);
    expect(seen).toHaveLength(0);
  });

  it('zwraca 404 dla nieistniejącego kontraktu', async () => {
    await expectError(
      service.create({ contractId: 999, title: 'Zlecenie testowe' }, actor),
      'NOT_FOUND',
      404,
      'Kontrakt nie istnieje.',
    );
    expect(await countRows('realization_orders')).toBe(0);
  });

  it('odrzuca datę zakończenia wcześniejszą niż rozpoczęcia', async () => {
    await expectError(
      service.create({
        contractId: 1,
        title: 'Zlecenie testowe',
        plannedStartAt: '2027-02-01T00:00:00.000Z',
        plannedEndAt: '2027-01-01T00:00:00.000Z',
      }, actor),
      'VALIDATION_FAILED',
      400,
    );
  });

  it('lista filtruje po kontrakcie i statusie oraz liczy postęp', async () => {
    const withTasks = await createOrder(1, 'Zlecenie z zadaniami');
    const empty = await createOrder(2, 'Zlecenie bez zadań');

    // Zadanie 1: 2 czynności, 1 wykonana (50%); zadanie 2: brak czynności (0%)
    await testDb.source.query(`INSERT INTO task_activities (task_id, is_completed) VALUES (1, TRUE), (1, FALSE)`);
    await testDb.source.query(
      `INSERT INTO realization_order_tasks (order_id, task_id, status) VALUES ($1, 1, 'PLANNED'), ($1, 2, 'IN_PROGRESS')`,
      [withTasks.id],
    );

    const all = await service.list({});
    expect(all.map(item => item.id)).toEqual([empty.id, withTasks.id]);

    const forContract = await service.list({ contractId: 1 });
    expect(forContract).toHaveLength(1);
    expect(forContract[0]).toMatchObject({
      id: withTasks.id,
      contractNumber: 'R0000001_A',
      contractName: 'Kontrakt testowy',
      taskCount: 2,
      progressPercent: 25,
      statusLabel: 'Zaplanowane',
    });

    const emptyItem = all.find(item => item.id === empty.id);
    expect(emptyItem).toMatchObject({ taskCount: 0, progressPercent: 0 });

    expect(await service.list({ status: 'CANCELLED' })).toHaveLength(0);
    expect(await service.list({ contractId: 2, status: 'PLANNED' })).toHaveLength(1);
  });

  it('getById zwraca 404 dla nieistniejącego zlecenia', async () => {
    await expectError(service.getById(12345), 'NOT_FOUND', 404, 'Zlecenie nie istnieje.');
  });

  it('update zapisuje zmianę z before/after w audycie', async () => {
    const order = await createOrder();

    const updated = await service.update(order.id, { title: 'Nowy tytuł zlecenia' }, actor);

    expect(updated.title).toBe('Nowy tytuł zlecenia');
    const details = await auditDetails('REALIZATION_ORDER_UPDATED');
    expect(details).toHaveLength(1);
    expect(details[0].orderId).toBe(order.id);
    expect((details[0].before as { title: string }).title).toBe('Zlecenie testowe');
    expect((details[0].after as { title: string }).title).toBe('Nowy tytuł zlecenia');
  });

  it('update zakończonego lub anulowanego zlecenia zwraca 409', async () => {
    const order = await createOrder();
    await service.cancel(order.id, 'Zlecenie zostało wycofane przez inwestora', actor);

    await expectError(
      service.update(order.id, { title: 'Próba zmiany' }, actor),
      'CONFLICT',
      409,
      'Zlecenia zakończonego lub anulowanego nie można zmieniać.',
    );
  });

  it('cancel bez powodu zwraca 400 i nie zmienia zlecenia', async () => {
    const order = await createOrder();

    await expectError(service.cancel(order.id, '   ', actor), 'VALIDATION_FAILED', 400);

    const unchanged = await service.getById(order.id);
    expect(unchanged.status).toBe('PLANNED');
    expect(await auditDetails('REALIZATION_ORDER_CANCELLED')).toHaveLength(0);
  });

  it('cancel zlecenia z zadaniem w realizacji zwraca 409', async () => {
    const order = await createOrder();
    await testDb.source.query(
      `INSERT INTO realization_order_tasks (order_id, task_id, status) VALUES ($1, 1, 'IN_PROGRESS')`,
      [order.id],
    );

    await expectError(
      service.cancel(order.id, 'Powód anulowania zlecenia', actor),
      'CONFLICT',
      409,
      'Nie można anulować zlecenia z rozpoczętymi pracami.',
    );
    expect((await service.getById(order.id)).status).toBe('PLANNED');
  });

  it('cancel zmienia zadania zaplanowane na REMOVED i zapisuje audyt z orderId', async () => {
    const order = await createOrder();
    await testDb.source.query(
      `INSERT INTO realization_order_tasks (order_id, task_id, status) VALUES ($1, 1, 'PLANNED'), ($1, 2, 'PLANNED')`,
      [order.id],
    );

    const cancelled = await service.cancel(order.id, 'Zlecenie wycofane przez inwestora', actor);

    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.cancelledReason).toBe('Zlecenie wycofane przez inwestora');

    const tasks = await testDb.source.query(
      `SELECT status, removed_reason FROM realization_order_tasks WHERE order_id = $1`,
      [order.id],
    );
    expect(tasks).toHaveLength(2);
    for (const task of tasks) {
      expect(task.status).toBe('REMOVED');
      expect(task.removed_reason).toBe('Anulowano zlecenie');
    }

    const details = await auditDetails('REALIZATION_ORDER_CANCELLED');
    expect(details).toHaveLength(1);
    expect(details[0].orderId).toBe(order.id);
    expect(details[0].removedTaskCount).toBe(2);
  });
});
