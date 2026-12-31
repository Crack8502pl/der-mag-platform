import { createTestDb, describePostgres, type TestDb } from './realizationTestDb';
import { DomainEventBus } from '../../../src/modules/events/DomainEventBus';
import { OrderDetailService } from '../../../src/modules/realization/services/OrderDetailService';
import { OrderTaskService } from '../../../src/modules/realization/services/OrderTaskService';
import { RealizationOrderService } from '../../../src/modules/realization/services/RealizationOrderService';
import type { RealizationActor } from '../../../src/modules/realization/contracts';

describePostgres('Szczegóły zlecenia (R-16)', () => {
  let testDb: TestDb;
  let details: OrderDetailService;
  let tasks: OrderTaskService;
  let orders: RealizationOrderService;
  const planner: RealizationActor = { id: 1, permissions: { realization: { plan: true } } };
  const admin: RealizationActor = { id: 6, permissions: { all: true } };
  const siteManager: RealizationActor = { id: 4, permissions: {} };
  const stranger: RealizationActor = { id: 5, permissions: {} };

  beforeAll(async () => {
    testDb = await createTestDb('realization_order_detail');
  });

  beforeEach(async () => {
    await testDb.reset();
    await sql(`INSERT INTO users (id, first_name, last_name, active) VALUES (1, 'Jan', 'Kowalski', TRUE)`);
    await sql(`INSERT INTO contracts (id, contract_number, custom_name) VALUES
      (1, 'R0000001_A', 'Kontrakt testowy'), (2, 'R0000002_B', 'Inny kontrakt')`);
    await sql(`INSERT INTO task_types (id, code) VALUES (1, 'SMW')`);
    await sql(`INSERT INTO subsystems (id, system_type) VALUES (1, 'SMW'), (2, 'SERWIS')`);
    // 1, 2, 4, 5 – podsystem 1 (SMW); 3 – SERWIS (wyłączony); 6 – bez podsystemu, status completed;
    // 7 – inny kontrakt; 8 – usunięte
    await sql(`INSERT INTO tasks (id, task_number, title, location, status, contract_id, task_type_id, subsystem_id, deleted_at) VALUES
      (1, 'Z00010126', 'Zadanie 1', 'Hala A', 'created', 1, 1, 1, NULL),
      (2, 'Z00020126', 'Zadanie 2', NULL, 'created', 1, 1, 1, NULL),
      (3, 'Z00030126', 'Serwis', NULL, 'created', 1, 1, 2, NULL),
      (4, 'Z00040126', 'Szafa', NULL, 'created', 1, 1, 1, NULL),
      (5, 'Z00050126', 'Anulowane', NULL, 'created', 1, 1, 1, NULL),
      (6, 'Z00060126', 'Ukończone', NULL, 'completed', 1, 1, NULL, NULL),
      (7, 'Z00070126', 'Inny kontrakt', NULL, 'created', 2, 1, NULL, NULL),
      (8, 'Z00080126', 'Usunięte', NULL, 'created', 1, 1, 1, now())`);
    const bus = new DomainEventBus();
    tasks = new OrderTaskService(testDb.source, bus);
    orders = new RealizationOrderService(testDb.source, bus);
    details = new OrderDetailService(testDb.source, tasks);
  });

  afterAll(async () => {
    await testDb.destroy();
  });

  function sql(query: string, parameters?: unknown[]) {
    return testDb.source.query(query, parameters);
  }

  async function createOrder(taskIds: number[]) {
    const order = await orders.create({ contractId: 1, title: 'Zlecenie testowe' }, planner);
    await tasks.addTasks(order.id, taskIds, planner);
    return order.id;
  }

  async function addCompletion(orderId: number, subsystemId: number, status: string) {
    await sql(`INSERT INTO completion_orders (id, subsystem_id, status) VALUES ($1, $2, $3)`, [orderId, subsystemId, status]);
  }

  async function addItem(id: number, orderId: number, status: string) {
    await sql(`INSERT INTO task_materials (id, task_id, material_name) VALUES ($1, 1, $2)`, [id, `Materiał ${id}`]);
    await sql(
      `INSERT INTO completion_items (id, completion_order_id, status, task_material_id) VALUES ($1, $2, $3, $1)`,
      [id, orderId, status],
    );
  }

  async function addLogistics(taskNumber: string, status: string, taskType = 'BUDYNEK') {
    await sql(
      `INSERT INTO subsystem_tasks (task_number, task_type, status, metadata) VALUES ($1, $2, $3, '{}')`,
      [taskNumber, taskType, status],
    );
  }

  it('zadanie w kompletacji ma etap „Kompletacja” i można je zaakceptować', async () => {
    const orderId = await createOrder([1]);
    await addLogistics('Z00010126', 'CREATED');

    const [task] = (await details.getDetail(orderId, planner)).tasks;

    expect(task).toMatchObject({
      taskNumber: 'Z00010126',
      title: 'Zadanie 1',
      location: 'Hala A',
      systemType: 'SMW',
      status: 'PLANNED',
      statusLabel: 'Zaplanowane',
      stage: 'COMPLETION',
      stageLabel: 'Kompletacja',
      ready: false,
      canRelease: true,
    });
    expect(task.missing).toEqual(['Kompletacja niezakończona']);
  });

  it('zadanie bez SubsystemTask jest zablokowane, a po akceptacji gotowe z nazwiskiem akceptującego', async () => {
    const orderId = await createOrder([1]);
    const [before] = (await details.getDetail(orderId, planner)).tasks;

    expect(before).toMatchObject({ stage: 'BLOCKED', stageLabel: 'Zablokowane', noLogistics: true, ready: false, release: null });

    await tasks.release([before.orderTaskId], 'Potwierdzone w teście', undefined, planner);
    const [after] = (await details.getDetail(orderId, planner)).tasks;

    expect(after).toMatchObject({
      stage: 'READY',
      ready: true,
      canRelease: false,
      release: { kind: 'NO_LOGISTICS', reason: 'Potwierdzone w teście', releasedBy: 'Jan Kowalski' },
    });
  });

  it('brak z magazynu trafia do shortages, nie do zwykłych braków zadania i wskazuje zadania podsystemu', async () => {
    const orderId = await createOrder([1]);
    await addLogistics('Z00010126', 'PREFABRICATION_COMPLETED');
    await addCompletion(1, 1, 'IN_PROGRESS');
    await addItem(1, 1, 'MISSING');

    const detail = await details.getDetail(orderId, admin);
    const [task] = detail.tasks;

    expect(task.missing).toEqual(['Brak z magazynu: Materiał 1 – wymaga akceptacji']);
    expect(task.ready).toBe(false);
    expect(task.shortages).toEqual([{
      completionItemId: 1,
      materialName: 'Materiał 1',
      substitute: null,
      accepted: false,
      supplemented: false,
      canSupplement: false,
      candidateTasks: [
        { taskId: 1, taskNumber: 'Z00010126' },
        { taskId: 2, taskNumber: 'Z00020126' },
        { taskId: 4, taskNumber: 'Z00040126' },
        { taskId: 5, taskNumber: 'Z00050126' },
      ],
    }]);
    expect(task.canRelease).toBe(true);
    expect((await details.getDetail(orderId, planner)).tasks[0].canRelease).toBe(false);
  });

  it('po akceptacji braku pokazuje zamiennik, brak wskazanych zadań i możliwość uzupełnienia dla kierownika', async () => {
    await sql(`INSERT INTO users (id, first_name, last_name, active) VALUES
      (2, 'Anna', 'Nowak', TRUE), (3, 'Piotr', 'Zieliński', TRUE), (4, 'Ewa', 'Wójcik', TRUE),
      (5, 'Obcy', 'Użytkownik', TRUE), (6, 'Admin', 'Testowy', TRUE)`);
    await sql(
      `INSERT INTO user_function_groups (user_id, function_group_id, valid_from)
       SELECT m.user_id, fg.id, now() - interval '1 day'
       FROM (VALUES (3, 'TECHNICAL_REVIEW'), (4, 'SITE_MANAGERS')) AS m(user_id, key)
       JOIN function_groups fg ON fg.key = m.key`,
    );
    const orderId = await createOrder([1]);
    await addLogistics('Z00010126', 'PREFABRICATION_COMPLETED');
    await addCompletion(1, 1, 'IN_PROGRESS');
    await addItem(1, 1, 'MISSING');
    const [orderTask] = (await details.getDetail(orderId, admin)).tasks;
    await tasks.release([orderTask.orderTaskId], 'Akceptacja w teście', [{ completionItemId: 1, taskIds: [1] }], admin);

    const forManager = (await details.getDetail(orderId, siteManager)).tasks[0];
    expect(forManager.shortages).toEqual([expect.objectContaining({
      accepted: true,
      canSupplement: true,
      candidateTasks: [],
    })]);
    expect(forManager.missing).toEqual([]);
    expect(forManager.release).toBeNull();
    expect((await details.getDetail(orderId, stranger)).tasks[0].shortages[0].canSupplement).toBe(false);
    expect((await details.getDetail(orderId, planner)).tasks[0].shortages[0].canSupplement).toBe(false);
  });

  it('bez czynności postęp wynosi 0 i oznacza brak listy, a zlecenie to średnia zadań', async () => {
    const orderId = await createOrder([1, 2]);
    await sql(`INSERT INTO task_activities (task_id, name, sequence, is_completed) VALUES
      (1, 'Czynność A', 1, TRUE), (1, 'Czynność B', 2, FALSE)`);

    const detail = await details.getDetail(orderId, planner);

    expect(detail.tasks.map(task => [task.taskNumber, task.progressPercent, task.noActivities])).toEqual([
      ['Z00010126', 50, false],
      ['Z00020126', 0, true],
    ]);
    expect(detail.tasks[0]).toMatchObject({ activitiesTotal: 2, activitiesCompleted: 1 });
    expect(detail.progressPercent).toBe(25);
  });

  it('usunięte zadanie nie występuje i nie wlicza się do postępu zlecenia', async () => {
    const orderId = await createOrder([1]);
    const [added] = await tasks.addTasks(orderId, [2], planner);
    await tasks.removeTask(added.id, 'Powód usunięcia testowy', planner);
    await sql(`INSERT INTO task_activities (task_id, name, sequence, is_completed) VALUES
      (1, 'Czynność A', 1, TRUE), (1, 'Czynność B', 2, FALSE)`);

    const detail = await details.getDetail(orderId, planner);

    expect(detail.tasks.map(task => task.taskNumber)).toEqual(['Z00010126']);
    expect(detail.progressPercent).toBe(50);
  });

  it('nieistniejące zlecenie zwraca 404', async () => {
    await expect(details.getDetail(999, planner)).rejects.toMatchObject({
      status: 404,
      message: 'Zlecenie nie istnieje.',
    });
  });

  it('lista dostępnych zadań pomija zadanie w zleceniu, pomocnicze, wyłączony typ, anulowane i inny kontrakt', async () => {
    await createOrder([1]);
    await addLogistics('Z00040126', 'CREATED', 'KOMPLETACJA_SZAF');
    await addLogistics('Z00050126', 'CANCELLED');

    const available = await details.availableTasks(1);

    expect(available.map(task => task.taskNumber)).toEqual(['Z00020126', 'Z00060126']);
    expect(available[0]).toMatchObject({ taskId: 2, systemType: 'SMW', stage: 'BLOCKED', stageLabel: 'Zablokowane' });
    // bez podsystemu typ pochodzi z task_types.code
    expect(available[1]).toMatchObject({ taskId: 6, systemType: 'SMW' });
  });
});
