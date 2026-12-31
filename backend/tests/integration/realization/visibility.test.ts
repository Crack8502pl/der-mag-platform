import express from 'express';
import request from 'supertest';
import { createTestDb, describePostgres, type TestDb } from './realizationTestDb';

jest.mock('../../../src/middleware/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => { req.userId = Number(req.headers['x-user']); next(); },
}));
jest.mock('../../../src/modules/function-groups/services/EffectivePermissionsService', () => ({
  EffectivePermissionsService: { forRequest: jest.fn() },
}));

import { EffectivePermissionsService } from '../../../src/modules/function-groups/services/EffectivePermissionsService';
import realizationRoutes from '../../../src/modules/realization/routes/realization.routes';
import { BrigadeAccessService } from '../../../src/modules/realization/services/BrigadeAccessService';

// 2027-01-04 to poniedziałek, 2027-01-06 to święto (środa), 2027-01-09 to sobota.
const PLANNER = 1;
const WORKER = 2;
const permissions: Record<number, object> = {
  [PLANNER]: { realization: { read: true, plan: true, execute: true, report: true, lateReport: true } },
  [WORKER]: { realization: { read: true, execute: true } },
};

const app = express();
app.use(express.json());
app.use('/api/realization', realizationRoutes);

describePostgres('Widoczność dla pracownika (R-27b, D-6)', () => {
  let testDb: TestDb;
  let access: BrigadeAccessService;
  let orderId: number;
  let foreignOrderId: number;

  beforeAll(async () => {
    testDb = await createTestDb('realization_visibility');
  });

  beforeEach(async () => {
    await testDb.reset();
    (EffectivePermissionsService.forRequest as jest.Mock).mockImplementation(async (req: { userId: number }) => ({
      userId: req.userId, roleName: 'x', permissions: permissions[req.userId], functionGroups: [],
    }));
    await sql(`INSERT INTO users (id, first_name, last_name) VALUES
      (1, 'Piotr', 'Planista'), (2, 'Jan', 'Pracownik'), (3, 'Adam', 'Kolega'), (4, 'Ewa', 'Obca')`);
    await sql(`INSERT INTO contracts (id, contract_number, custom_name) VALUES (1, 'R0000001_A', 'Kontrakt testowy')`);
    await sql(`INSERT INTO task_types (id, code) VALUES (1, 'SMW')`);
    await sql(`INSERT INTO subsystems (id, system_type) VALUES (1, 'SMW')`);
    await sql(`INSERT INTO tasks (id, task_number, title, contract_id, task_type_id, subsystem_id) VALUES
      (1, 'Z00010126', 'Pierwsze', 1, 1, 1), (2, 'Z00020126', 'Drugie', 1, 1, 1), (3, 'Z00030126', 'Trzecie', 1, 1, 1)`);
    await sql(`INSERT INTO brigades (id, code, name, active) VALUES
      (1, 'WA1', 'Brygada własna', TRUE), (2, 'WA2', 'Brygada obca', TRUE)`);
    await member(1, 1, WORKER);
    await member(2, 1, 3);
    await member(3, 2, 4);
    access = new BrigadeAccessService(testDb.source);
    orderId = await createOrder('Zlecenie własne');
    foreignOrderId = await createOrder('Zlecenie obce');
  });

  afterAll(async () => {
    await testDb.destroy();
  });

  function sql(query: string, parameters?: unknown[]) {
    return testDb.source.query(query, parameters);
  }

  function member(id: number, brigadeId: number, userId: number) {
    return sql(
      `INSERT INTO brigade_members (id, brigade_id, user_id, "workDays", valid_from, active)
       VALUES ($1, $2, $3, '[1,2,3,4,5]', '2027-01-01', TRUE)`,
      [id, brigadeId, userId],
    );
  }

  const get = (url: string, user = WORKER) => request(app).get(`/api/realization${url}`).set('x-user', String(user));
  const post = (url: string, body: object) => request(app).post(`/api/realization${url}`)
    .set('x-user', String(PLANNER)).send(body);

  async function createOrder(title: string): Promise<number> {
    const res = await post('/orders', { contractId: 1, title }).expect(201);
    return res.body.data.id;
  }

  async function addTasks(order: number, taskIds: number[]): Promise<number[]> {
    const res = await post(`/orders/${order}/tasks`, { taskIds }).expect(201);
    return res.body.data.map((task: { id: number }) => task.id);
  }

  async function addEntry(order: number, day: string, extra: Record<string, unknown> = {}): Promise<number> {
    const res = await post(`/orders/${order}/schedule`, {
      brigadeId: 1, startsAt: `${day}T08:00:00+01:00`, endsAt: `${day}T12:00:00+01:00`, ...extra,
    }).expect(201);
    return res.body.data.id;
  }

  function extraDay(memberId: number, day: string, order = orderId) {
    return sql(
      `INSERT INTO realization_extra_work_days (brigade_member_id, work_date, order_id, late, created_by_id, created_at)
       VALUES ($1, $2, $3, FALSE, 1, now())`,
      [memberId, day, order],
    );
  }

  const range = (query = '') => get(`/schedule?from=2027-01-01T00:00:00%2B01:00&to=2027-02-01T00:00:00%2B01:00${query}`);
  const ids = (res: request.Response) => res.body.data.map((item: { id: number }) => item.id);

  /** Sprawdza wszystkie pięć tras odczytu z danymi zlecenia. */
  async function expectHidden() {
    expect((await get('/orders').expect(200)).body.data).toEqual([]);
    for (const url of [`/orders/${orderId}`, `/orders/${orderId}/schedule`, `/orders/${orderId}/extra-days`]) {
      const res = await get(url).expect(404);
      expect(res.body.message).toBe('Zlecenie nie istnieje.');
    }
    expect((await range().expect(200)).body.data).toEqual([]);
    expect(await access.visibleOrderIds(WORKER)).toEqual([]);
    expect(await access.visibleOrderTaskIds(WORKER)).toEqual([]);
  }

  async function expectVisible(entryId: number) {
    expect(ids(await get('/orders').expect(200))).toEqual([orderId]);
    await get(`/orders/${orderId}`).expect(200);
    expect(ids(await get(`/orders/${orderId}/schedule`).expect(200))).toEqual([entryId]);
    await get(`/orders/${orderId}/extra-days`).expect(200);
    expect(ids(await range().expect(200))).toEqual([entryId]);
  }

  it('dzień wpisu w workDays i w okresie przynależności daje dostęp tylko do własnego zlecenia', async () => {
    const own = await addEntry(orderId, '2027-01-04');
    await addEntry(foreignOrderId, '2027-01-04', { brigadeId: 2 });

    await expectVisible(own);
    for (const url of [`/orders/${foreignOrderId}`, `/orders/${foreignOrderId}/schedule`, `/orders/${foreignOrderId}/extra-days`]) {
      await get(url).expect(404);
    }
    expect((await range('&brigadeId=2').expect(200)).body.data).toEqual([]);
    // Planista widzi wszystko, mimo że ma też execute.
    expect(ids(await get('/orders', PLANNER).expect(200)).sort()).toEqual([orderId, foreignOrderId].sort());
    await get(`/orders/${foreignOrderId}`, PLANNER).expect(200);
    expect((await get(`/orders/${foreignOrderId}/schedule`, PLANNER).expect(200)).body.data).toHaveLength(1);
  });

  it.each([
    ['dzień spoza workDays (sobota)', '2027-01-09', ''],
    ['święto w dniu z workDays', '2027-01-06', ''],
    ['przed valid_from', '2027-01-04', `valid_from = '2027-01-05'`],
    ['po valid_to', '2027-01-05', `valid_to = '2027-01-04'`],
    ['członek z active = false', '2027-01-04', 'active = FALSE'],
  ])('nie widać: %s', async (_name, day, change) => {
    await addEntry(orderId, day);
    if (change) await sql(`UPDATE brigade_members SET ${change} WHERE id = 1`);

    await expectHidden();
  });

  it('nie widać wpisu obcej brygady ani wpisu usuniętego; samo tasks.brigade_id nie daje dostępu', async () => {
    await addEntry(orderId, '2027-01-04', { brigadeId: 2 });
    const removed = await addEntry(orderId, '2027-01-04');
    await post(`/schedule/${removed}/delete`, {}).expect(200);
    await addTasks(orderId, [1]);
    await sql(`UPDATE tasks SET brigade_id = 1 WHERE id = 1`);

    await expectHidden();
  });

  it('dodatkowy dzień daje dostęp w sobotę i w święto; wycofany go nie daje', async () => {
    const saturday = await addEntry(orderId, '2027-01-09');
    await extraDay(1, '2027-01-09');
    await expectVisible(saturday);

    await sql(`UPDATE realization_extra_work_days SET removed_at = now()`);
    await expectHidden();

    await sql(`UPDATE realization_schedule_entries SET starts_at = '2027-01-06T08:00:00+01:00', ends_at = '2027-01-06T12:00:00+01:00'`);
    await extraDay(1, '2027-01-06');
    await expectVisible(saturday);
  });

  it('wystarczy jeden dzień wpisu przez północ; koniec o północy nie liczy następnego dnia', async () => {
    // Niedziela 22:00 – poniedziałek 02:00 w Warszawie (w UTC początek i koniec 3 i 4 stycznia).
    const overnight = await addEntry(orderId, '2027-01-04', {
      startsAt: '2027-01-03T22:00:00+01:00', endsAt: '2027-01-04T02:00:00+01:00',
    });
    await expectVisible(overnight);

    await sql(`UPDATE realization_schedule_entries SET ends_at = '2027-01-04T00:00:00+01:00'`);
    await expectHidden();
  });

  it('zakończone członkostwo pokazuje wpisy z czasu przynależności, bez późniejszych i ich konfliktów', async () => {
    const during = await addEntry(orderId, '2027-01-04');
    const overlappingLater = await addEntry(orderId, '2027-01-04', {
      startsAt: '2027-01-04T10:00:00+01:00', endsAt: '2027-01-05T12:00:00+01:00',
    });
    const after = await addEntry(orderId, '2027-01-05');
    await sql(`UPDATE brigade_members SET valid_to = '2027-01-04' WHERE id = 1`);

    const list = (await get(`/orders/${orderId}/schedule`).expect(200)).body.data;

    expect(list.map((entry: { id: number }) => entry.id)).toEqual([during, overlappingLater]);
    expect(list.map((entry: { conflicts: number[] }) => entry.conflicts)).toEqual([[overlappingLater], [during]]);
    expect(ids(await range().expect(200))).not.toContain(after);
  });

  it('nieaktywna brygada: widać archiwum, zmiana daje 409, activeBrigadesOnly je pomija', async () => {
    const [orderTaskId] = await addTasks(orderId, [1]);
    const entry = await addEntry(orderId, '2027-01-04');
    await sql(`UPDATE brigades SET active = FALSE WHERE id = 1`);

    await expectVisible(entry);
    await request(app).put(`/api/realization/schedule/${entry}`).set('x-user', String(PLANNER)).send({}).expect(409);
    expect(await access.visibleOrderIds(WORKER)).toEqual([orderId]);
    expect(await access.visibleOrderTaskIds(WORKER)).toEqual([orderTaskId]);
    expect(await access.visibleOrderIds(WORKER, { activeBrigadesOnly: true })).toEqual([]);
    expect(await access.visibleOrderTaskIds(WORKER, { activeBrigadesOnly: true })).toEqual([]);
  });

  it('wpis zadania: tylko to zadanie w szczegółach, postępie, liczniku i kandydatach braków', async () => {
    const [visible, hidden] = await addTasks(orderId, [1, 2]);
    await sql(`INSERT INTO task_activities (task_id, is_completed) VALUES (1, FALSE), (2, TRUE)`);
    await sql(`INSERT INTO completion_orders (id, subsystem_id, status) VALUES (1, 1, 'COMPLETED')`);
    await sql(`INSERT INTO completion_items (id, completion_order_id, status) VALUES (1, 1, 'MISSING')`);
    await addEntry(orderId, '2027-01-04', { orderTaskId: visible });
    await addEntry(orderId, '2027-01-04', { orderTaskId: hidden, brigadeId: 2 });

    const detail = (await get(`/orders/${orderId}`).expect(200)).body.data;
    const [listed] = (await get('/orders').expect(200)).body.data;

    expect(detail.tasks.map((task: { orderTaskId: number }) => task.orderTaskId)).toEqual([visible]);
    expect(detail.tasks[0].shortages[0].candidateTasks).toEqual([{ taskId: 1, taskNumber: 'Z00010126' }]);
    expect(detail.progressPercent).toBe(0);
    expect(listed).toMatchObject({ taskCount: 1, progressPercent: 0 });
    expect((await get(`/orders/${orderId}/schedule`).expect(200)).body.data).toHaveLength(1);
    expect((await range().expect(200)).body.data).toHaveLength(1);
    const planned = (await get(`/orders/${orderId}`, PLANNER).expect(200)).body.data;
    expect(planned.tasks).toHaveLength(2);

    // Wpis całego zlecenia odsłania wszystkie zadania.
    await addEntry(orderId, '2027-01-05');
    expect((await get(`/orders/${orderId}`).expect(200)).body.data.tasks).toHaveLength(2);
  });

  it('wpis usuniętego zadania nie daje dostępu do zlecenia', async () => {
    const [orderTaskId] = await addTasks(orderId, [1]);
    await addEntry(orderId, '2027-01-04', { orderTaskId });
    await post(`/order-tasks/${orderTaskId}/remove`, { reason: 'Zadanie przeniesione na inny termin' }).expect(200);

    await expectHidden();
  });

  it('dodatkowe dni zlecenia: tylko własna brygada i dni przynależności', async () => {
    await addEntry(orderId, '2027-01-04');
    await extraDay(1, '2027-01-09'); // własny
    await extraDay(2, '2027-01-09'); // kolega, pracownik też należy w tym dniu
    await extraDay(2, '2027-01-10'); // kolega, pracownik w tym dniu nie należy
    await extraDay(3, '2027-01-09'); // obca brygada

    const own = (await get(`/orders/${orderId}/extra-days`).expect(200)).body.data;
    const all = (await get(`/orders/${orderId}/extra-days`, PLANNER).expect(200)).body.data;

    expect(own.map((day: { brigadeMemberId: number; date: string }) => [day.brigadeMemberId, day.date]))
      .toEqual([[1, '2027-01-09'], [2, '2027-01-09']]);
    expect(all).toHaveLength(4);
  });

  it('raport po terminie, dostępne zadania i lista brygad są zamknięte dla pracownika', async () => {
    await sql(`INSERT INTO realization_extra_work_days
      (brigade_member_id, work_date, order_id, late, created_by_id, created_at)
      VALUES (1, '2027-01-09', $1, TRUE, 1, now())`, [orderId]);
    const late = '/extra-days/late?from=2027-01-01&to=2027-01-31';

    await get(late).expect(403);
    await get('/contracts/1/available-tasks').expect(403);
    await get('/schedule/brigades').expect(403);
    expect((await get(late, PLANNER).expect(200)).body.data.events).toHaveLength(1);

    permissions[WORKER] = { realization: { read: true, execute: true, lateReport: true } };
    try {
      expect((await get(late).expect(200)).body.data).toEqual({ events: [], counts: [] });
    } finally {
      permissions[WORKER] = { realization: { read: true, execute: true } };
    }
  });
});
