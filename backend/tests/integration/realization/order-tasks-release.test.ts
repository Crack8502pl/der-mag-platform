import { createTestDb, describePostgres, type TestDb } from './realizationTestDb';
import { DomainEventBus } from '../../../src/modules/events/DomainEventBus';
import { OrderTaskService } from '../../../src/modules/realization/services/OrderTaskService';
import { RealizationOrderService } from '../../../src/modules/realization/services/RealizationOrderService';
import { computeReadiness } from '../../../src/modules/realization/logic/readiness';
import type { RealizationActor } from '../../../src/modules/realization/contracts';

describePostgres('Wczytywanie logistyki i braków (R-15a)', () => {
  let testDb: TestDb;
  let service: OrderTaskService;
  let orders: RealizationOrderService;
  const actor: RealizationActor = { id: 1, permissions: { realization: { plan: true } } };

  beforeAll(async () => {
    testDb = await createTestDb('realization_order_tasks_release');
  });

  beforeEach(async () => {
    await testDb.reset();
    await sql(`INSERT INTO users (id) VALUES (1)`);
    await sql(`INSERT INTO contracts (id, contract_number, custom_name) VALUES (1, 'R0000001_A', 'Kontrakt testowy')`);
    await sql(`INSERT INTO task_types (id, code) VALUES (1, 'SMW'), (2, 'SSP')`);
    await sql(`INSERT INTO subsystems (id, system_type) VALUES (1, 'SMW'), (2, 'SSP')`);
    // 1, 2 – podsystem 1; 3 – podsystem 2; 4 – bez podsystemu; 5 – usunięte z podsystemu 1
    await sql(`INSERT INTO tasks (id, task_number, contract_id, task_type_id, subsystem_id, deleted_at) VALUES
      (1, 'Z00010126', 1, 1, 1, NULL), (2, 'Z00020126', 1, 1, 1, NULL), (3, 'Z00030126', 1, 1, 2, NULL),
      (4, 'Z00040126', 1, 1, NULL, NULL), (5, 'Z00050126', 1, 1, 1, now())`);
    const bus = new DomainEventBus();
    service = new OrderTaskService(testDb.source, bus);
    orders = new RealizationOrderService(testDb.source, bus);
  });

  afterAll(async () => {
    await testDb.destroy();
  });

  function sql(query: string, parameters?: unknown[]) {
    return testDb.source.query(query, parameters);
  }

  function logistics(taskIds: number[]) {
    return service.loadLogisticsInput(testDb.source.manager, taskIds);
  }

  function shortages(taskIds: number[]) {
    return service.loadShortages(testDb.source.manager, taskIds);
  }

  async function itemIds(taskIds: number[]) {
    const result = await shortages(taskIds);
    return taskIds.map(taskId => result.get(taskId)?.map(shortage => shortage.completionItemId));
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

  async function accept(shortageId: number, completionItemId: number, taskIds: number[], substitute: string | null = null) {
    await sql(
      `INSERT INTO realization_shortages (id, completion_item_id, material_name, substitute, accept_reason, accepted_by_id)
       VALUES ($1, $2, 'Materiał', $3, 'Akceptacja braku w teście', 1)`,
      [shortageId, completionItemId, substitute],
    );
    for (const taskId of taskIds) {
      await sql(`INSERT INTO realization_shortage_tasks (shortage_id, task_id) VALUES ($1, $2)`, [shortageId, taskId]);
    }
  }

  it('wczytuje status, prefabrykację i zadania pomocnicze wielu zadań', async () => {
    await sql(`INSERT INTO subsystem_tasks (id, task_number, task_type, status, metadata) VALUES
      (1, 'Z00010126', 'BUDYNEK', 'COMPLETION_COMPLETED', '{}'),
      (2, 'Z00030126', 'BUDYNEK', 'CREATED', '{}'),
      (3, 'Z00100126', 'KOMPLETACJA_SZAF', 'CREATED', '{"sourceTaskNumber":"Z00010126"}'),
      (4, 'Z00110126', 'KOMPLETACJA_WYSYLKI', 'DEPLOYED', '{"sourceTaskNumber":"Z00010126"}'),
      (5, 'Z00120126', 'BUDYNEK', 'CREATED', '{"sourceTaskNumber":"Z00010126"}')`);

    const result = await logistics([1, 3, 4]);

    expect(result.get(1)).toEqual({
      subsystemTaskStatus: 'COMPLETION_COMPLETED',
      requiresPrefabrication: true,
      auxiliaryTasks: [
        { taskNumber: 'Z00100126', taskType: 'KOMPLETACJA_SZAF', status: 'CREATED' },
        { taskNumber: 'Z00110126', taskType: 'KOMPLETACJA_WYSYLKI', status: 'DEPLOYED' },
      ],
    });
    expect(result.get(3)).toEqual({ subsystemTaskStatus: 'CREATED', requiresPrefabrication: false, auxiliaryTasks: [] });
    // bez podsystemu typ pochodzi z task_types.code (SMW)
    expect(result.get(4)).toEqual({ subsystemTaskStatus: null, requiresPrefabrication: true, auxiliaryTasks: [] });
  });

  it('przy braku wiersza ustawień typu nie wymaga prefabrykacji', async () => {
    await sql(`DELETE FROM realization_type_settings WHERE system_type = 'SMW'`);

    expect((await logistics([1])).get(1)?.requiresPrefabrication).toBe(false);
  });

  it('wybiera pozycje braków według statusu pozycji i kompletacji', async () => {
    await addCompletion(1, 1, 'IN_PROGRESS');
    await addCompletion(2, 1, 'COMPLETED');
    await addCompletion(3, 1, 'PARTIAL_ISSUED');
    await addCompletion(4, 1, 'CANCELLED');
    await addItem(1, 1, 'MISSING');
    await addItem(2, 1, 'PENDING');
    await addItem(3, 2, 'PENDING');
    await addItem(4, 2, 'SCANNED');
    await addItem(5, 3, 'PARTIAL');
    await addItem(6, 4, 'MISSING');

    expect(await itemIds([1, 2, 3, 4, 5])).toEqual([[1, 3, 5], [1, 3, 5], [], [], []]);
    expect((await shortages([1])).get(1)?.[0]).toEqual({
      completionItemId: 1, materialName: 'Materiał 1', substitute: null, accepted: false, supplemented: false,
    });
  });

  it('bierze nazwę materiału ze starego BOM', async () => {
    await addCompletion(1, 1, 'IN_PROGRESS');
    await sql(`INSERT INTO workflow_generated_bom_items (id, item_name) VALUES (7, 'Kamera ze starego BOM')`);
    await sql(`INSERT INTO completion_items (id, completion_order_id, status, bom_item_id) VALUES (1, 1, 'MISSING', 7)`);

    expect((await shortages([1])).get(1)?.[0].materialName).toBe('Kamera ze starego BOM');
  });

  it('brak zaakceptowany dotyczy tylko wskazanych zadań, z zamiennikiem i osobnym uzupełnieniem', async () => {
    await addCompletion(1, 1, 'IN_PROGRESS');
    await addItem(1, 1, 'MISSING');
    await addItem(2, 1, 'PENDING');
    await accept(1, 1, [1], 'Zamiennik testowy');
    await accept(2, 2, [1, 2]);
    await sql(`UPDATE realization_shortage_tasks SET supplemented_at = now() WHERE shortage_id = 2 AND task_id = 2`);

    const result = await shortages([1, 2]);

    expect(result.get(1)).toEqual([
      { completionItemId: 1, materialName: 'Materiał 1', substitute: 'Zamiennik testowy', accepted: true, supplemented: false },
      { completionItemId: 2, materialName: 'Materiał 2', substitute: null, accepted: true, supplemented: false },
    ]);
    expect(result.get(2)).toEqual([
      { completionItemId: 2, materialName: 'Materiał 2', substitute: null, accepted: true, supplemented: true },
    ]);

    await sql(`UPDATE completion_items SET status = 'SCANNED'`);
    expect(await itemIds([1, 2])).toEqual([[], []]);
  });

  it('składa dane gotowości zadania zlecenia', async () => {
    const order = await orders.create({ contractId: 1, title: 'Zlecenie testowe' }, actor);
    const [orderTask] = await service.addTasks(order.id, [1], actor);
    await addCompletion(1, 1, 'IN_PROGRESS');
    await addItem(1, 1, 'MISSING');
    await sql(
      `UPDATE realization_order_tasks SET release_kind = 'NO_LOGISTICS', release_reason = 'Dopuszczone w teście',
       released_by_id = 1, released_at = now() WHERE id = $1`,
      [orderTask.id],
    );

    const loaded = await service.loadReadinessInput(testDb.source.manager, orderTask.id);

    expect(loaded.orderTask.id).toBe(orderTask.id);
    expect(loaded.taskNumber).toBe('Z00010126');
    expect(loaded.input).toEqual({
      orderTaskStatus: 'PLANNED',
      subsystemTaskStatus: null,
      requiresPrefabrication: true,
      release: { kind: 'NO_LOGISTICS', reason: 'Dopuszczone w teście' },
      auxiliaryTasks: [],
      shortages: [
        { completionItemId: 1, materialName: 'Materiał 1', substitute: null, accepted: false, supplemented: false },
      ],
    });
    expect(computeReadiness(loaded.input).ready).toBe(false);
    await expect(service.loadReadinessInput(testDb.source.manager, 999)).rejects.toMatchObject({ status: 404 });
  });
});
