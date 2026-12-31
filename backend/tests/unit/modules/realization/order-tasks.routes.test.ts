import express from 'express';
import request from 'supertest';
import { RealizationError } from '../../../../src/modules/realization/errors';

jest.mock('../../../../src/middleware/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => { req.userId = 1; next(); },
}));
jest.mock('../../../../src/modules/function-groups/services/EffectivePermissionsService', () => ({
  EffectivePermissionsService: { forRequest: jest.fn() },
}));
jest.mock('../../../../src/modules/realization/services/RealizationOrderService', () => ({
  realizationOrders: { list: jest.fn(), create: jest.fn(), update: jest.fn(), cancel: jest.fn() },
}));
jest.mock('../../../../src/modules/realization/services/OrderDetailService', () => ({
  orderDetails: { getDetail: jest.fn(), availableTasks: jest.fn() },
}));
jest.mock('../../../../src/modules/realization/services/OrderTaskService', () => ({
  orderTasks: {
    addTasks: jest.fn(),
    release: jest.fn(),
    confirmSupplement: jest.fn(),
    removeTask: jest.fn(),
    syncActivities: jest.fn(),
  },
}));

import { EffectivePermissionsService } from '../../../../src/modules/function-groups/services/EffectivePermissionsService';
import { orderDetails } from '../../../../src/modules/realization/services/OrderDetailService';
import { orderTasks } from '../../../../src/modules/realization/services/OrderTaskService';
import realizationRoutes from '../../../../src/modules/realization/routes/realization.routes';

const details = orderDetails as unknown as Record<'availableTasks', jest.Mock>;
const tasks = orderTasks as unknown as Record<'addTasks' | 'release' | 'confirmSupplement' | 'removeTask' | 'syncActivities', jest.Mock>;
const forRequest = EffectivePermissionsService.forRequest as jest.Mock;

const allow = (permissions: object) => forRequest.mockResolvedValue({
  userId: 1,
  roleName: 'x',
  rolePermissions: permissions,
  permissions,
  functionGroups: [],
});

const planner = { realization: { plan: true } };
const actor = { id: 1, permissions: planner };

const app = express();
app.use(express.json());
app.use('/api/realization', realizationRoutes);

describe('trasy zadań zlecenia realizacji', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('GET available-tasks bez plan zwraca 403', async () => {
    allow({ realization: { read: true } });

    const res = await request(app).get('/api/realization/contracts/3/available-tasks');

    expect(res.status).toBe(403);
    expect(details.availableTasks).not.toHaveBeenCalled();
  });

  it('GET available-tasks z plan zwraca 200 i przekazuje id kontraktu', async () => {
    allow(planner);
    details.availableTasks.mockResolvedValue([{ taskId: 9 }]);

    const res = await request(app).get('/api/realization/contracts/3/available-tasks');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [{ taskId: 9 }] });
    expect(details.availableTasks).toHaveBeenCalledWith(3);
  });

  it('POST /orders/:id/tasks bez plan zwraca 403', async () => {
    allow({ realization: { read: true } });

    const res = await request(app).post('/api/realization/orders/5/tasks').send({ taskIds: [1] });

    expect(res.status).toBe(403);
    expect(tasks.addTasks).not.toHaveBeenCalled();
  });

  it('POST /orders/:id/tasks z plan zwraca 201 i przekazuje aktora', async () => {
    allow(planner);
    tasks.addTasks.mockResolvedValue([{ id: 11 }]);

    const res = await request(app).post('/api/realization/orders/5/tasks').send({ taskIds: [1, 2] });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true, data: [{ id: 11 }] });
    expect(tasks.addTasks).toHaveBeenCalledWith(5, [1, 2], actor);
  });

  it('POST /orders/:id/tasks: konflikt z details trafia do odpowiedzi 409', async () => {
    allow(planner);
    const problems = [{ taskId: 1, taskNumber: 'Z00010126', problem: 'Zadanie jest już w zleceniu' }];
    tasks.addTasks.mockRejectedValue(new RealizationError('CONFLICT', 'Nie można dodać zadań do zlecenia.', problems));

    const res = await request(app).post('/api/realization/orders/5/tasks').send({ taskIds: [1] });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      success: false,
      code: 'CONFLICT',
      message: 'Nie można dodać zadań do zlecenia.',
      details: problems,
    });
  });

  it('POST /order-tasks/release bez plan trafia do serwisu, który sprawdza prawo', async () => {
    allow({ realization: { read: true } });
    tasks.release.mockResolvedValue([{ id: 4 }]);

    const res = await request(app).post('/api/realization/order-tasks/release').send({
      orderTaskIds: [4],
      reason: 'Powód akceptacji zadania',
      shortages: [{ completionItemId: 7, taskIds: [], substitute: 'Zamiennik' }],
    });

    expect(res.status).toBe(200);
    expect(tasks.release).toHaveBeenCalledWith(
      [4],
      'Powód akceptacji zadania',
      [{ completionItemId: 7, taskIds: [], substitute: 'Zamiennik' }],
      { id: 1, permissions: { realization: { read: true } } },
    );
  });

  it('POST /order-tasks/release: FORBIDDEN z serwisu daje 403', async () => {
    allow({ realization: { read: true } });
    tasks.release.mockRejectedValue(new RealizationError('FORBIDDEN', 'Nie masz uprawnień do tej akceptacji.'));

    const res = await request(app).post('/api/realization/order-tasks/release').send({
      orderTaskIds: [4],
      reason: 'Powód akceptacji zadania',
    });

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ success: false, code: 'FORBIDDEN' });
  });

  it('POST /order-tasks/:id/shortages/:completionItemId/supplement: sukces przekazuje aktora', async () => {
    allow({ realization: { read: true } });
    tasks.confirmSupplement.mockResolvedValue(undefined);

    const res = await request(app).post('/api/realization/order-tasks/5/shortages/7/supplement');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: null });
    expect(tasks.confirmSupplement).toHaveBeenCalledWith(5, 7, { id: 1, permissions: { realization: { read: true } } });
  });

  it('POST supplement: FORBIDDEN z serwisu daje 403', async () => {
    allow({ realization: { read: true } });
    tasks.confirmSupplement.mockRejectedValue(new RealizationError('FORBIDDEN', 'Uzupełnienie potwierdza kierownik robót lub dział techniczny.'));

    const res = await request(app).post('/api/realization/order-tasks/5/shortages/7/supplement');

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ success: false, code: 'FORBIDDEN' });
  });

  it('POST /order-tasks/:id/remove bez plan zwraca 403', async () => {
    allow({ realization: { read: true } });

    const res = await request(app).post('/api/realization/order-tasks/5/remove').send({ reason: 'Powód usunięcia zadania' });

    expect(res.status).toBe(403);
    expect(tasks.removeTask).not.toHaveBeenCalled();
  });

  it('POST /order-tasks/:id/remove z plan zwraca 200 i przekazuje powód oraz aktora', async () => {
    allow(planner);
    tasks.removeTask.mockResolvedValue({ id: 5, status: 'REMOVED' });

    const res = await request(app).post('/api/realization/order-tasks/5/remove').send({ reason: 'Powód usunięcia zadania' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { id: 5, status: 'REMOVED' } });
    expect(tasks.removeTask).toHaveBeenCalledWith(5, 'Powód usunięcia zadania', actor);
  });

  it('POST /order-tasks/:id/sync-activities bez plan zwraca 403', async () => {
    allow({ realization: { read: true } });

    const res = await request(app).post('/api/realization/order-tasks/5/sync-activities');

    expect(res.status).toBe(403);
    expect(tasks.syncActivities).not.toHaveBeenCalled();
  });

  it('POST /order-tasks/:id/sync-activities z plan zwraca 200 i przekazuje aktora', async () => {
    allow(planner);
    tasks.syncActivities.mockResolvedValue({ added: 2 });

    const res = await request(app).post('/api/realization/order-tasks/5/sync-activities');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { added: 2 } });
    expect(tasks.syncActivities).toHaveBeenCalledWith(5, actor);
  });

  it('niepoprawny identyfikator zadania zlecenia daje 400', async () => {
    allow(planner);

    const res = await request(app).post('/api/realization/order-tasks/abc/remove').send({ reason: 'Powód usunięcia zadania' });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ success: false, code: 'VALIDATION_FAILED' });
    expect(tasks.removeTask).not.toHaveBeenCalled();
  });
});
