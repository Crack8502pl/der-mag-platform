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
  realizationOrders: {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    cancel: jest.fn(),
  },
}));
jest.mock('../../../../src/modules/realization/services/OrderDetailService', () => ({
  orderDetails: {
    getDetail: jest.fn(),
    availableTasks: jest.fn(),
  },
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
import { realizationOrders } from '../../../../src/modules/realization/services/RealizationOrderService';
import { orderDetails } from '../../../../src/modules/realization/services/OrderDetailService';
import realizationRoutes from '../../../../src/modules/realization/routes/realization.routes';

const service = realizationOrders as unknown as Record<'list' | 'create' | 'update' | 'cancel', jest.Mock>;
const details = orderDetails as unknown as Record<'getDetail' | 'availableTasks', jest.Mock>;
const forRequest = EffectivePermissionsService.forRequest as jest.Mock;

const allow = (permissions: object) => forRequest.mockResolvedValue({
  userId: 1,
  roleName: 'x',
  rolePermissions: permissions,
  permissions,
  functionGroups: [],
});

const app = express();
app.use(express.json());
app.use('/api/realization', realizationRoutes);

describe('trasy zleceń realizacji', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('GET /orders z uprawnieniem read zwraca 200 i dane z serwisu', async () => {
    allow({ realization: { read: true } });
    service.list.mockResolvedValue([{ id: 7 }]);

    const res = await request(app).get('/api/realization/orders');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [{ id: 7 }] });
  });

  it('GET /orders bez uprawnienia realization.read zwraca 403', async () => {
    allow({ realization: { plan: true } });

    const res = await request(app).get('/api/realization/orders');

    expect(res.status).toBe(403);
    expect(service.list).not.toHaveBeenCalled();
  });

  it('POST /orders z samym read zwraca 403', async () => {
    allow({ realization: { read: true } });

    const res = await request(app).post('/api/realization/orders').send({ title: 'Zlecenie' });

    expect(res.status).toBe(403);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('POST /orders z uprawnieniem plan zwraca 201', async () => {
    allow({ realization: { plan: true } });
    service.create.mockResolvedValue({ id: 3 });

    const res = await request(app).post('/api/realization/orders').send({ title: 'Zlecenie' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true, data: { id: 3 } });
    expect(service.create).toHaveBeenCalledWith({ title: 'Zlecenie' }, { id: 1, permissions: { realization: { plan: true } } });
  });

  it('RealizationError NOT_FOUND z serwisu daje 404 z kodem i komunikatem po polsku', async () => {
    allow({ realization: { read: true } });
    details.getDetail.mockRejectedValue(new RealizationError('NOT_FOUND', 'Zlecenie nie istnieje.'));

    const res = await request(app).get('/api/realization/orders/5');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, code: 'NOT_FOUND', message: 'Zlecenie nie istnieje.' });
  });

  it('nieznany wyjątek z serwisu daje 500 z komunikatem po polsku bez treści wyjątku', async () => {
    allow({ realization: { read: true } });
    details.getDetail.mockRejectedValue(new Error('tajny szczegół bazy'));

    const res = await request(app).get('/api/realization/orders/5');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ success: false, message: 'Nie udało się wykonać operacji realizacji.' });
    expect(JSON.stringify(res.body)).not.toContain('tajny szczegół bazy');
  });

  it('status spoza ORDER_STATUSES daje 400', async () => {
    allow({ realization: { read: true } });

    const res = await request(app).get('/api/realization/orders?status=XYZ');

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ success: false, code: 'VALIDATION_FAILED' });
    expect(service.list).not.toHaveBeenCalled();
  });

  it('niepoprawny identyfikator w adresie daje 400', async () => {
    allow({ realization: { read: true } });

    const res = await request(app).get('/api/realization/orders/abc');

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ success: false, code: 'VALIDATION_FAILED' });
    expect(details.getDetail).not.toHaveBeenCalled();
  });

  it('uprawnienie admina all przepuszcza do listy zleceń', async () => {
    allow({ all: true });
    service.list.mockResolvedValue([]);

    const res = await request(app).get('/api/realization/orders');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [] });
  });

  it('GET /orders/:id z uprawnieniem read zwraca 200 i wynik getDetail z aktorem', async () => {
    allow({ realization: { read: true } });
    details.getDetail.mockResolvedValue({ order: { id: 5 }, tasks: [] });

    const res = await request(app).get('/api/realization/orders/5');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { order: { id: 5 }, tasks: [] } });
    expect(details.getDetail).toHaveBeenCalledWith(5, { id: 1, permissions: { realization: { read: true } } });
  });

  it('GET /orders/:id bez uprawnienia realization.read zwraca 403', async () => {
    allow({ realization: { plan: true } });

    const res = await request(app).get('/api/realization/orders/5');

    expect(res.status).toBe(403);
    expect(details.getDetail).not.toHaveBeenCalled();
  });

  it('pracownik z ograniczeniem brygadowym dostaje pustą listę zleceń (D-6)', async () => {
    allow({ realization: { read: true, execute: true } });

    const res = await request(app).get('/api/realization/orders');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [] });
    expect(service.list).not.toHaveBeenCalled();
  });

  it('pracownik z ograniczeniem brygadowym dostaje 404 przy szczegółach zlecenia (D-6)', async () => {
    allow({ realization: { read: true, execute: true } });

    const res = await request(app).get('/api/realization/orders/5');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, code: 'NOT_FOUND', message: 'Zlecenie nie istnieje.' });
    expect(details.getDetail).not.toHaveBeenCalled();
  });

  it('PUT /orders/:id z samym read zwraca 403', async () => {
    allow({ realization: { read: true } });

    const res = await request(app).put('/api/realization/orders/5').send({ title: 'Nowy tytuł' });

    expect(res.status).toBe(403);
    expect(service.update).not.toHaveBeenCalled();
  });

  it('PUT /orders/:id z uprawnieniem plan zwraca 200', async () => {
    allow({ realization: { plan: true } });
    service.update.mockResolvedValue({ id: 5, title: 'Nowy tytuł' });

    const res = await request(app).put('/api/realization/orders/5').send({ title: 'Nowy tytuł' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { id: 5, title: 'Nowy tytuł' } });
    expect(service.update).toHaveBeenCalledWith(5, { title: 'Nowy tytuł' }, { id: 1, permissions: { realization: { plan: true } } });
  });

  it('POST /orders/:id/cancel z samym read zwraca 403', async () => {
    allow({ realization: { read: true } });

    const res = await request(app).post('/api/realization/orders/5/cancel').send({ reason: 'Powód anulowania' });

    expect(res.status).toBe(403);
    expect(service.cancel).not.toHaveBeenCalled();
  });

  it('POST /orders/:id/cancel z uprawnieniem plan zwraca 200', async () => {
    allow({ realization: { plan: true } });
    service.cancel.mockResolvedValue({ id: 5, status: 'CANCELLED' });

    const res = await request(app).post('/api/realization/orders/5/cancel').send({ reason: 'Powód anulowania' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { id: 5, status: 'CANCELLED' } });
    expect(service.cancel).toHaveBeenCalledWith(5, 'Powód anulowania', { id: 1, permissions: { realization: { plan: true } } });
  });

  it('identyfikator w adresie większy niż zakres int4 daje 400, nie 500', async () => {
    allow({ realization: { read: true } });

    const res = await request(app).get('/api/realization/orders/9999999999');

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ success: false, code: 'VALIDATION_FAILED' });
    expect(details.getDetail).not.toHaveBeenCalled();
  });

  it('contractId w zapytaniu większy niż zakres int4 daje 400, nie 500', async () => {
    allow({ realization: { read: true } });

    const res = await request(app).get('/api/realization/orders?contractId=2147483648');

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ success: false, code: 'VALIDATION_FAILED' });
    expect(service.list).not.toHaveBeenCalled();
  });
});
