// R25 – Zadania w zleceniu i gotowość: blokada bez logistyki, jedno zadanie w jednym zleceniu, czynności z szablonów.
import { ApiSession, createContract, createTask, expectStatus, loginAdmin, unique } from './helpers';

const ORDERS = '/api/realization/orders';
const ORDER_TASKS = '/api/realization/order-tasks';
const ACTIVITY_TEMPLATES = '/api/realization/settings/activity-templates';

interface CoverageRow { taskTypeId: number; activeTemplates: number }

/** Typ zadania bez aktywnych czynności – tylko wtedy zadanie startuje z „Brak listy czynności”. */
async function taskTypeWithoutTemplates(admin: ApiSession): Promise<number> {
  const rows: CoverageRow[] = expectStatus(await admin.get('/api/realization/settings/coverage'), 200,
    'GET /api/realization/settings/coverage').data;
  const empty = rows.find(row => row.activeTemplates === 0);
  if (!empty) {
    throw new Error('Brak typu zadania bez aktywnych czynności – nie można sprawdzić stanu „Brak listy czynności”.');
  }
  return empty.taskTypeId;
}

async function orderDetail(admin: ApiSession, orderId: number): Promise<any> {
  return expectStatus(await admin.get(`${ORDERS}/${orderId}`), 200, `GET ${ORDERS}/:id`).data;
}

async function createOrder(admin: ApiSession, contractId: number): Promise<{ id: number }> {
  return expectStatus(await admin.post(ORDERS, { contractId, title: unique('Zlecenie') }), 201, `POST ${ORDERS}`).data;
}

describe('R25: zadania w zleceniu i gotowość', () => {
  it('zadanie bez logistyki jest zablokowane; drugie zlecenie = 409; akceptacja wymaga powodu 10+ znaków', async () => {
    const admin = await loginAdmin();
    const contract = await createContract(admin);
    const task = await createTask(admin, { contractId: contract.id });
    const orderA = await createOrder(admin, contract.id);
    const orderB = await createOrder(admin, contract.id);

    const added = expectStatus(await admin.post(`${ORDERS}/${orderA.id}/tasks`, { taskIds: [task.id] }), 201,
      `POST ${ORDERS}/:id/tasks (zlecenie A)`).data;
    const orderTaskId = added[0].id;

    const blocked = (await orderDetail(admin, orderA.id)).tasks.find((row: { taskId: number }) => row.taskId === task.id);
    expect(blocked).toBeDefined();
    expect(blocked.stage).toBe('BLOCKED');
    expect(blocked.stageLabel).toBe('Zablokowane');
    expect(blocked.noLogistics).toBe(true);
    expect(blocked.ready).toBe(false);

    const conflict = expectStatus(await admin.post(`${ORDERS}/${orderB.id}/tasks`, { taskIds: [task.id] }), 409,
      `POST ${ORDERS}/:id/tasks (zlecenie B)`);
    expect(conflict.code).toBe('CONFLICT');

    expectStatus(await admin.post(`${ORDER_TASKS}/release`, { orderTaskIds: [orderTaskId], reason: 'Krótki' }), 400,
      `POST ${ORDER_TASKS}/release (powód < 10 znaków)`);

    expectStatus(await admin.post(`${ORDER_TASKS}/release`, {
      orderTaskIds: [orderTaskId],
      reason: 'Logistyka potwierdzona przez kierownika',
    }), 200, `POST ${ORDER_TASKS}/release`);

    const released = (await orderDetail(admin, orderA.id)).tasks.find((row: { taskId: number }) => row.taskId === task.id);
    expect(released.ready).toBe(true);
  });

  it('czynności z szablonu: 0% bez listy czynności; uzupełnienie dodaje 1, ponowne uzupełnienie 0', async () => {
    const admin = await loginAdmin();
    const contract = await createContract(admin);
    const taskTypeId = await taskTypeWithoutTemplates(admin);
    const task = await createTask(admin, { contractId: contract.id, taskTypeId });
    const order = await createOrder(admin, contract.id);
    const added = expectStatus(await admin.post(`${ORDERS}/${order.id}/tasks`, { taskIds: [task.id] }), 201,
      `POST ${ORDERS}/:id/tasks`).data;
    const orderTaskId = added[0].id;

    const before = (await orderDetail(admin, order.id)).tasks.find((row: { taskId: number }) => row.taskId === task.id);
    expect(before.noActivities).toBe(true);
    expect(before.activitiesTotal).toBe(0);
    expect(before.progressPercent).toBe(0);

    const templateName = unique('Czynność regresji');
    let templateId: number | null = null;
    try {
      const template = expectStatus(await admin.post(ACTIVITY_TEMPLATES, {
        taskTypeId,
        name: templateName,
        requiresPhoto: false,
        minPhotos: 0,
        isMandatory: true,
      }), 201, `POST ${ACTIVITY_TEMPLATES}`).data;
      templateId = template.id;

      const first = expectStatus(await admin.post(`${ORDER_TASKS}/${orderTaskId}/sync-activities`, {}), 200,
        `POST ${ORDER_TASKS}/:id/sync-activities (pierwszy)`).data;
      expect(first.added).toBe(1);

      const second = expectStatus(await admin.post(`${ORDER_TASKS}/${orderTaskId}/sync-activities`, {}), 200,
        `POST ${ORDER_TASKS}/:id/sync-activities (ponowny)`).data;
      expect(second.added).toBe(0);

      const after = (await orderDetail(admin, order.id)).tasks.find((row: { taskId: number }) => row.taskId === task.id);
      expect(after.noActivities).toBe(false);
      expect(after.activitiesTotal).toBe(1);
    } finally {
      // Dezaktywacja zostawia typ bez aktywnych czynności, więc test można powtarzać na tej samej bazie.
      if (templateId !== null) {
        expectStatus(await admin.post(`${ACTIVITY_TEMPLATES}/${templateId}/deactivate`, {}), 200,
          `POST ${ACTIVITY_TEMPLATES}/:id/deactivate`);
      }
    }
  });
});
