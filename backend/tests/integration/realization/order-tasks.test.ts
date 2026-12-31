import { createTestDb, describePostgres, type TestDb } from './realizationTestDb';
import { DomainEventBus, type DomainEvent } from '../../../src/modules/events/DomainEventBus';
import { OrderTaskService } from '../../../src/modules/realization/services/OrderTaskService';
import { RealizationOrderService } from '../../../src/modules/realization/services/RealizationOrderService';
import { RealizationError } from '../../../src/modules/realization/errors';
import type { RealizationActor } from '../../../src/modules/realization/contracts';

describePostgres('Zadania w zleceniu realizacji (R-14)', () => {
  let testDb: TestDb;
  let bus: DomainEventBus;
  let service: OrderTaskService;
  let orders: RealizationOrderService;
  const actor: RealizationActor = { id: 1, permissions: { realization: { plan: true } } };
  const reason = 'Zadanie przeniesione na inny termin';

  beforeAll(async () => {
    testDb = await createTestDb('realization_order_tasks_service');
  });

  beforeEach(async () => {
    await testDb.reset();
    await sql(`INSERT INTO users (id) VALUES (1)`);
    await sql(`INSERT INTO contracts (id, contract_number, custom_name) VALUES
      (1, 'R0000001_A', 'Kontrakt testowy'), (2, 'R0000002_B', 'Kontrakt drugi')`);
    await sql(`INSERT INTO task_types (id, code) VALUES (1, 'SMW'), (2, 'SERWIS')`);
    await sql(`INSERT INTO subsystems (id, system_type) VALUES (1, 'SMW'), (2, 'SERWIS')`);
    // 1, 2 – poprawne; 3 – inny kontrakt; 4 – pomocnicze; 5 – typ SERWIS z podsystemu;
    // 6 – do innego zlecenia; 7 – anulowane w logistyce; 8 – SERWIS bez podsystemu; 9 – usunięte
    await sql(`INSERT INTO tasks (id, task_number, contract_id, task_type_id, subsystem_id, deleted_at) VALUES
      (1, 'Z00010126', 1, 1, 1, NULL), (2, 'Z00020126', 1, 1, 1, NULL), (3, 'Z00030126', 2, 1, 1, NULL),
      (4, 'Z00040126', 1, 1, 1, NULL), (5, 'Z00050126', 1, 1, 2, NULL), (6, 'Z00060126', 1, 1, 1, NULL),
      (7, 'Z00070126', 1, 1, 1, NULL), (8, 'Z00080126', 1, 2, NULL, NULL), (9, 'Z00090126', 1, 1, 1, now())`);
    await sql(`INSERT INTO subsystem_tasks (id, task_number, task_type, status) VALUES
      (1, 'Z00010126', 'BUDYNEK', 'CREATED'), (2, 'Z00040126', 'KOMPLETACJA_SZAF', 'CREATED'),
      (3, 'Z00070126', 'BUDYNEK', 'CANCELLED')`);
    bus = new DomainEventBus();
    service = new OrderTaskService(testDb.source, bus);
    orders = new RealizationOrderService(testDb.source, bus);
  });

  afterAll(async () => {
    await testDb.destroy();
  });

  function sql(query: string, parameters?: unknown[]) {
    return testDb.source.query(query, parameters);
  }

  function createOrder(contractId = 1) {
    return orders.create({ contractId, title: 'Zlecenie testowe' }, actor);
  }

  async function expectError(promise: Promise<unknown>, code: string, status: number): Promise<RealizationError> {
    const error = await promise.then(() => null, (failure: unknown) => failure);
    expect(error).toBeInstanceOf(RealizationError);
    expect(error).toMatchObject({ code, status });
    return error as RealizationError;
  }

  async function counts() {
    const [row] = await sql(`SELECT
      (SELECT COUNT(*)::int FROM realization_order_tasks) AS "orderTasks",
      (SELECT COUNT(*)::int FROM task_activities) AS activities,
      (SELECT COUNT(*)::int FROM audit_logs) AS audit`);
    return row;
  }

  async function auditDetails(eventType: string): Promise<Array<Record<string, unknown>>> {
    const rows = await sql(`SELECT details FROM audit_logs WHERE event_type = $1 ORDER BY id`, [eventType]);
    return rows.map((row: { details: Record<string, unknown> }) => row.details);
  }

  async function addTemplates() {
    await sql(`INSERT INTO activity_templates (task_type_id, name, description, sequence, requires_photo, active) VALUES
      (1, 'Montaż', 'Opis montażu', 1, TRUE, TRUE), (1, 'Pomiary', NULL, 2, FALSE, TRUE),
      (1, 'Stara czynność', NULL, 3, FALSE, FALSE)`);
  }

  async function problemsFor(orderId: number, taskIds: number[]) {
    const error = await expectError(service.addTasks(orderId, taskIds, actor), 'CONFLICT', 409);
    return error.details as Array<{ taskId: number; taskNumber: string | null; problem: string }>;
  }

  it('dodaje dwa zadania jako PLANNED z audytem i zdarzeniem', async () => {
    const order = await createOrder();
    const seen: DomainEvent[] = [];
    bus.subscribe('REALIZATION_TASKS_ADDED', event => { seen.push(event); });

    const added = await service.addTasks(order.id, [1, 2], actor);

    expect(added.map(item => [item.taskId, item.status, item.addedById])).toEqual([[1, 'PLANNED', 1], [2, 'PLANNED', 1]]);
    expect((await counts()).orderTasks).toBe(2);
    const details = await auditDetails('REALIZATION_TASKS_ADDED');
    expect(details).toEqual([{
      targetType: 'realization_order',
      orderId: order.id,
      taskIds: [1, 2],
      taskNumbers: ['Z00010126', 'Z00020126'],
      activitiesAdded: 0,
    }]);
    expect(seen).toHaveLength(1);
  });

  it('zbiera wszystkie problemy w jeden błąd i niczego nie zapisuje', async () => {
    await addTemplates();
    const other = await createOrder();
    await service.addTasks(other.id, [6], actor);
    const order = await createOrder();
    const before = await counts();

    const problems = await problemsFor(order.id, [1, 3, 4, 5, 6]);

    expect(problems).toEqual([
      { taskId: 3, taskNumber: 'Z00030126', problem: 'Zadanie należy do innego kontraktu' },
      { taskId: 4, taskNumber: 'Z00040126', problem: 'Zadanie pomocnicze logistyki nie może być w zleceniu' },
      { taskId: 5, taskNumber: 'Z00050126', problem: 'Ten typ zadań jest wyłączony z realizacji' },
      { taskId: 6, taskNumber: 'Z00060126', problem: `Zadanie jest już w zleceniu ${other.orderNumber}` },
    ]);
    expect(await counts()).toEqual(before);
  });

  it('odrzuca zadanie anulowane, wyłączony typ bez podsystemu, usunięte i nieistniejące', async () => {
    const order = await createOrder();

    expect(await problemsFor(order.id, [7, 8, 9, 999])).toEqual([
      { taskId: 7, taskNumber: 'Z00070126', problem: 'Zadanie anulowane w logistyce' },
      { taskId: 8, taskNumber: 'Z00080126', problem: 'Ten typ zadań jest wyłączony z realizacji' },
      { taskId: 9, taskNumber: 'Z00090126', problem: 'Zadanie nie istnieje' },
      { taskId: 999, taskNumber: null, problem: 'Zadanie nie istnieje' },
    ]);
  });

  it('odrzuca zlecenie anulowane, nieistniejące i niepoprawną listę', async () => {
    const order = await createOrder();
    await orders.cancel(order.id, 'Zlecenie wycofane przez inwestora', actor);

    await expectError(service.addTasks(order.id, [1], actor), 'CONFLICT', 409);
    await expectError(service.addTasks(12345, [1], actor), 'NOT_FOUND', 404);
    await expectError(service.addTasks(order.id, [], actor), 'VALIDATION_FAILED', 400);
  });

  it('zamienia naruszenie indeksu zadania na CONFLICT', async () => {
    const order = await createOrder();
    await sql(`CREATE FUNCTION duplicate_order_task() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF pg_trigger_depth() = 1 THEN
          INSERT INTO realization_order_tasks (order_id, task_id, status) VALUES (NEW.order_id, NEW.task_id, 'PLANNED');
        END IF;
        RETURN NEW;
      END $$`);
    await sql(`CREATE TRIGGER duplicate_order_task BEFORE INSERT ON realization_order_tasks
      FOR EACH ROW EXECUTE FUNCTION duplicate_order_task()`);

    const error = await expectError(service.addTasks(order.id, [1], actor), 'CONFLICT', 409);

    expect(error.message).toBe('Zadanie jest już w zleceniu');
    expect((await counts()).orderTasks).toBe(0);
  });

  it('uzupełnia tylko brakujące czynności z aktywnych szablonów', async () => {
    await addTemplates();
    await sql(`INSERT INTO task_activities (task_id, activity_template_id, name)
      SELECT 1, id, name FROM activity_templates WHERE name = 'Montaż'`);
    const order = await createOrder();

    const [orderTask] = await service.addTasks(order.id, [1], actor);

    expect((await auditDetails('REALIZATION_TASKS_ADDED'))[0].activitiesAdded).toBe(1);
    const activities = await sql(
      `SELECT name, sequence, requires_photo, is_completed FROM task_activities WHERE task_id = 1 ORDER BY id`,
    );
    expect(activities).toHaveLength(2);
    expect(activities[1]).toEqual({ name: 'Pomiary', sequence: 2, requires_photo: false, is_completed: false });

    expect(await service.syncActivities(orderTask.id, actor)).toEqual({ added: 0 });
    expect(await auditDetails('REALIZATION_ACTIVITIES_SYNCED')).toEqual([
      { targetType: 'realization_order_task', orderId: order.id, orderTaskId: orderTask.id, added: 0 },
    ]);
  });

  it('syncActivities dodaje nowy szablon, a dla zgłoszonego zadania zwraca 409', async () => {
    const order = await createOrder();
    const [orderTask] = await service.addTasks(order.id, [1], actor);
    await addTemplates();

    expect(await service.syncActivities(orderTask.id, actor)).toEqual({ added: 2 });
    expect(await service.syncActivities(orderTask.id, actor)).toEqual({ added: 0 });

    await sql(`UPDATE realization_order_tasks SET status = 'SUBMITTED' WHERE id = $1`, [orderTask.id]);
    await expectError(service.syncActivities(orderTask.id, actor), 'CONFLICT', 409);
  });

  it('usuwa zadanie PLANNED z powodem i pozwala dodać je do innego zlecenia', async () => {
    const order = await createOrder();
    const [orderTask] = await service.addTasks(order.id, [1], actor);

    const removed = await service.removeTask(orderTask.id, reason, actor);

    expect(removed).toMatchObject({ status: 'REMOVED', removedReason: reason });
    expect(removed.removedAt).toBeInstanceOf(Date);
    expect(await auditDetails('REALIZATION_TASK_REMOVED')).toEqual([{
      targetType: 'realization_order_task', orderId: order.id, orderTaskId: orderTask.id, taskId: 1, reason,
    }]);
    const other = await createOrder();
    expect(await service.addTasks(other.id, [1], actor)).toHaveLength(1);
  });

  it('nie usuwa zadania IN_PROGRESS, bez powodu ani nieistniejącego', async () => {
    const order = await createOrder();
    const [orderTask] = await service.addTasks(order.id, [1], actor);

    await expectError(service.removeTask(orderTask.id, 'krótki', actor), 'VALIDATION_FAILED', 400);
    await expectError(service.removeTask(12345, reason, actor), 'NOT_FOUND', 404);
    await sql(`UPDATE realization_order_tasks SET status = 'IN_PROGRESS' WHERE id = $1`, [orderTask.id]);
    const error = await expectError(service.removeTask(orderTask.id, reason, actor), 'CONFLICT', 409);

    expect(error.message).toBe('Nie można usunąć zadania z rozpoczętymi pracami.');
    expect(await auditDetails('REALIZATION_TASK_REMOVED')).toHaveLength(0);
  });
});
