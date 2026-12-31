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

  describe('akceptacja i uzupełnienie (R-15b)', () => {
    const REASON = 'Akceptacja w teście';
    const projectManager: RealizationActor = { id: 2, permissions: {} };
    const technical: RealizationActor = { id: 3, permissions: {} };
    const siteManager: RealizationActor = { id: 4, permissions: {} };
    const stranger: RealizationActor = { id: 5, permissions: {} };
    const admin: RealizationActor = { id: 6, permissions: { all: true } };

    beforeEach(async () => {
      await sql(`INSERT INTO users (id) VALUES (2), (3), (4), (5), (6)`);
      await sql(`UPDATE users SET active = TRUE`);
      await sql(`UPDATE contracts SET project_manager_id = 2`);
      await sql(
        `INSERT INTO user_function_groups (user_id, function_group_id, valid_from)
         SELECT m.user_id, fg.id, now() - interval '1 day'
         FROM (VALUES (3, 'TECHNICAL_REVIEW'), (4, 'SITE_MANAGERS')) AS m(user_id, key)
         JOIN function_groups fg ON fg.key = m.key`,
      );
    });

    async function createOrderTasks(taskIds: number[]) {
      const order = await orders.create({ contractId: 1, title: 'Zlecenie testowe' }, actor);
      return (await service.addTasks(order.id, taskIds, actor)).map(orderTask => orderTask.id);
    }

    async function addLogistics(taskNumber: string, status: string) {
      await sql(
        `INSERT INTO subsystem_tasks (task_number, task_type, status, metadata) VALUES ($1, 'BUDYNEK', $2, '{}')`,
        [taskNumber, status],
      );
    }

    async function addShortages(...ids: number[]) {
      await addCompletion(1, 1, 'IN_PROGRESS');
      for (const id of ids) {
        await addItem(id, 1, 'MISSING');
      }
    }

    async function readiness(orderTaskId: number) {
      return computeReadiness((await service.loadReadinessInput(testDb.source.manager, orderTaskId)).input);
    }

    async function audits(eventType: string) {
      const rows = await sql(`SELECT details FROM audit_logs WHERE event_type = $1 ORDER BY id`, [eventType]);
      return rows.map((row: { details: unknown }) => row.details);
    }

    async function expectNothingSaved() {
      expect(await sql(`SELECT id FROM realization_shortages`)).toEqual([]);
      expect(await sql(`SELECT id FROM realization_shortage_tasks`)).toEqual([]);
      expect(await sql(`SELECT id FROM realization_order_tasks WHERE release_kind IS NOT NULL`)).toEqual([]);
      expect(await audits('REALIZATION_TASKS_RELEASED')).toEqual([]);
    }

    it('dopuszcza zadania bez logistyki, a po pojawieniu się logistyki przyjmuje OVERRIDE', async () => {
      const ids = await createOrderTasks([1, 2]);

      const released = await service.release(ids, REASON, undefined, actor);

      expect(released.map(orderTask => orderTask.releaseKind)).toEqual(['NO_LOGISTICS', 'NO_LOGISTICS']);
      expect((await readiness(ids[0])).ready).toBe(true);
      expect((await readiness(ids[1])).ready).toBe(true);

      await addLogistics('Z00010126', 'CREATED');
      expect((await readiness(ids[0])).ready).toBe(false);
      const [again] = await service.release([ids[0]], REASON, [], actor);
      expect(again.releaseKind).toBe('OVERRIDE');
      expect((await readiness(ids[0])).ready).toBe(true);
    });

    it('nie zapisuje niczego, gdy w paczce jest zadanie już gotowe', async () => {
      await addLogistics('Z00010126', 'CREATED');
      await addLogistics('Z00020126', 'PREFABRICATION_COMPLETED');
      const ids = await createOrderTasks([1, 2]);

      await expect(service.release(ids, REASON, [], actor)).rejects.toMatchObject({
        status: 409,
        details: [{ orderTaskId: ids[1], taskNumber: 'Z00020126', problem: 'Zadanie jest już gotowe – akceptacja niepotrzebna' }],
      });
      await expectNothingSaved();

      const [released] = await service.release([ids[0]], REASON, [], actor);
      expect(released.releaseKind).toBe('OVERRIDE');
    });

    it('akceptacja braku ze wskazaniem jednego zadania usuwa go z drugiego', async () => {
      const ids = await createOrderTasks([1, 2]);
      await addShortages(1);
      expect(await itemIds([1, 2])).toEqual([[1], [1]]);

      await service.release(ids, REASON, [{ completionItemId: 1, taskIds: [1], substitute: '  Zamiennik  ' }], projectManager);

      expect(await itemIds([1, 2])).toEqual([[1], []]);
      expect((await shortages([1])).get(1)?.[0]).toMatchObject({ accepted: true, substitute: 'Zamiennik' });
      // bez „plan” dopuszczone zostaje tylko zadanie, przy którym brak pozostał
      expect((await readiness(ids[0])).ready).toBe(true);
      expect((await readiness(ids[1])).ready).toBe(false);
      expect(await audits('REALIZATION_TASKS_RELEASED')).toEqual([
        expect.objectContaining({
          orderTaskIds: ids,
          kinds: { [ids[0]]: 'NO_LOGISTICS' },
          approvedAs: 'PROJECT_MANAGER',
          shortages: [{ completionItemId: 1, materialName: 'Materiał 1', taskIds: [1], substitute: 'Zamiennik' }],
        }),
      ]);
    });

    it.each([
      ['brak wpisu', []],
      ['puste taskIds', [{ completionItemId: 1, taskIds: [] }]],
      ['zadanie z innego podsystemu', [{ completionItemId: 1, taskIds: [1, 3] }]],
    ])('odrzuca akceptację: %s', async (_name, entries) => {
      const ids = await createOrderTasks([1]);
      await addShortages(1);

      await expect(service.release(ids, REASON, entries, technical)).rejects.toMatchObject({
        status: 409,
        details: [{ orderTaskId: ids[0], taskNumber: 'Z00010126', problem: 'Wskaż zadania, których dotyczy brak' }],
      });
      await expectNothingSaved();
    });

    it('zwraca 404 dla nieistniejącej pozycji kompletacji i niczego nie zapisuje', async () => {
      const ids = await createOrderTasks([1]);
      await addShortages(1);

      await expect(service.release(ids, REASON, [
        { completionItemId: 1, taskIds: [1] },
        { completionItemId: 999, taskIds: [1] },
      ], admin)).rejects.toMatchObject({ status: 404 });
      await expectNothingSaved();
    });

    it.each([
      ['kierownik projektu', projectManager, 'PROJECT_MANAGER'],
      ['dział techniczny', technical, 'TECHNICAL'],
      ['admin', admin, 'ADMIN'],
    ])('brak akceptuje: %s', async (_name, approver, approvedAs) => {
      const ids = await createOrderTasks([1]);
      await addShortages(1);

      await service.release(ids, REASON, [{ completionItemId: 1, taskIds: [1] }], approver);

      expect(await audits('REALIZATION_TASKS_RELEASED')).toEqual([expect.objectContaining({ approvedAs })]);
    });

    it('nie pozwala akceptować braku z samym „plan” ani zadania bez braków bez „plan”', async () => {
      const ids = await createOrderTasks([1, 3]);
      await addShortages(1);

      await expect(service.release([ids[0]], REASON, [{ completionItemId: 1, taskIds: [1] }], actor))
        .rejects.toMatchObject({ status: 403 });
      await expect(service.release([ids[1]], REASON, [], projectManager)).rejects.toMatchObject({ status: 403 });
      await expectNothingSaved();
    });

    it('przyjmuje brak przy zadaniu odebranym, a odrzuca anulowane i krótki powód', async () => {
      const ids = await createOrderTasks([1, 2]);
      await addShortages(1);
      const entries = [{ completionItemId: 1, taskIds: [1] }];

      await expect(service.release([ids[0]], 'krótki', entries, admin)).rejects.toMatchObject({ status: 400 });
      await addLogistics('Z00020126', 'CANCELLED');
      await expect(service.release([ids[1]], REASON, entries, admin)).rejects.toMatchObject({
        status: 409,
        details: [expect.objectContaining({ problem: 'Zadanie anulowane w logistyce nie może być dopuszczone' })],
      });
      await expectNothingSaved();

      await sql(`UPDATE realization_order_tasks SET status = 'ACCEPTED' WHERE id = $1`, [ids[0]]);
      const [accepted] = await service.release([ids[0]], REASON, entries, admin);
      expect(accepted.releaseKind).toBeNull();
      expect((await shortages([1])).get(1)?.[0].accepted).toBe(true);
    });

    it('zapisuje osobny wpis audytu dla każdego zlecenia', async () => {
      const first = await createOrderTasks([1]);
      const second = await createOrderTasks([3]);

      await service.release([...first, ...second], REASON, [], actor);

      const entries = await audits('REALIZATION_TASKS_RELEASED');
      expect(entries.map((entry: { orderTaskIds: number[] }) => entry.orderTaskIds)).toEqual([first, second]);
    });

    it('potwierdza uzupełnienie każdej pozycji osobno', async () => {
      const [orderTaskId] = await createOrderTasks([1]);
      await addShortages(1, 2, 3);
      await service.release([orderTaskId], REASON, [
        { completionItemId: 1, taskIds: [1] },
        { completionItemId: 2, taskIds: [1] },
        { completionItemId: 3, taskIds: [1], substitute: 'Zamiennik' },
      ], admin);
      const supplemented = async () => (await shortages([1])).get(1)?.map(shortage => shortage.supplemented);

      for (const other of [stranger, projectManager, admin, actor]) {
        await expect(service.confirmSupplement(orderTaskId, 1, other)).rejects.toMatchObject({ status: 403 });
      }
      await service.confirmSupplement(orderTaskId, 1, siteManager);
      expect(await supplemented()).toEqual([true, false, false]);
      await expect(service.confirmSupplement(orderTaskId, 1, siteManager)).rejects.toMatchObject({ status: 409 });
      await expect(service.confirmSupplement(orderTaskId, 3, technical)).rejects.toMatchObject({ status: 409 });
      await expect(service.confirmSupplement(orderTaskId, 999, technical)).rejects.toMatchObject({ status: 404 });
      await service.confirmSupplement(orderTaskId, 2, technical);
      expect(await supplemented()).toEqual([true, true, false]);

      expect(await audits('REALIZATION_SHORTAGE_SUPPLEMENTED')).toEqual([
        expect.objectContaining({ orderTaskId, completionItemId: 1, materialName: 'Materiał 1' }),
        expect.objectContaining({ orderTaskId, completionItemId: 2, materialName: 'Materiał 2' }),
      ]);
    });
  });
});
