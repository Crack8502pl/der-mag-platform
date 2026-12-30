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
    getById: jest.fn(),
    update: jest.fn(),
    cancel: jest.fn(),
  },
}));

import { EffectivePermissionsService } from '../../../../src/modules/function-groups/services/EffectivePermissionsService';
import { realizationOrders } from '../../../../src/modules/realization/services/RealizationOrderService';
import realizationRoutes from '../../../../src/modules/realization/routes/realization.routes';

const service = realizationOrders as unknown as Record<'list' | 'create' | 'getById' | 'update' | 'cancel', jest.Mock>;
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
    service.getById.mockRejectedValue(new RealizationError('NOT_FOUND', 'Zlecenie nie istnieje.'));

    const res = await request(app).get('/api/realization/orders/5');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, code: 'NOT_FOUND', message: 'Zlecenie nie istnieje.' });
  });

  it('nieznany wyjątek z serwisu daje 500 z komunikatem po polsku bez treści wyjątku', async () => {
    allow({ realization: { read: true } });
    service.getById.mockRejectedValue(new Error('tajny szczegół bazy'));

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
    expect(service.getById).not.toHaveBeenCalled();
  });

  it('uprawnienie admina all przepuszcza do listy zleceń', async () => {
    allow({ all: true });
    service.list.mockResolvedValue([]);

    const res = await request(app).get('/api/realization/orders');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [] });
  });
});
