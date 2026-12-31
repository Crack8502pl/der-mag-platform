import express from 'express';
import request from 'supertest';

jest.mock('../../../../src/middleware/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => { req.userId = 1; next(); },
}));
jest.mock('../../../../src/modules/function-groups/services/EffectivePermissionsService', () => ({
  EffectivePermissionsService: { forRequest: jest.fn() },
}));
jest.mock('../../../../src/modules/realization/services/ScheduleService', () => ({
  scheduleService: {
    listForOrder: jest.fn(),
    listForRange: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  },
}));
jest.mock('../../../../src/services/BrigadeService', () => {
  const getBrigades = jest.fn();
  return { BrigadeService: jest.fn(() => ({ getBrigades })) };
});

import { EffectivePermissionsService } from '../../../../src/modules/function-groups/services/EffectivePermissionsService';
import { scheduleService } from '../../../../src/modules/realization/services/ScheduleService';
import { BrigadeService } from '../../../../src/services/BrigadeService';
import realizationRoutes from '../../../../src/modules/realization/routes/realization.routes';

const schedule = scheduleService as unknown as Record<'listForOrder' | 'listForRange' | 'create' | 'update' | 'remove', jest.Mock>;
const forRequest = EffectivePermissionsService.forRequest as jest.Mock;

const allow = (permissions: object) => forRequest.mockResolvedValue({
  userId: 1,
  roleName: 'x',
  rolePermissions: permissions,
  permissions,
  functionGroups: [],
});

const planner = { realization: { plan: true, read: true } };
const reader = { realization: { read: true } };
const worker = { realization: { read: true, execute: true } };
const actor = { id: 1, permissions: planner };

const app = express();
app.use(express.json());
app.use('/api/realization', realizationRoutes);

describe('trasy harmonogramu realizacji', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('GET /schedule/brigades bez plan zwraca 403', async () => {
    allow(reader);

    const res = await request(app).get('/api/realization/schedule/brigades');

    expect(res.status).toBe(403);
    expect(BrigadeService).not.toHaveBeenCalled();
  });

  it('GET /schedule/brigades z plan zwraca tylko id, kod i nazwę aktywnych brygad', async () => {
    allow(planner);
    const getBrigades = new BrigadeService().getBrigades as jest.Mock;
    getBrigades.mockResolvedValue({ brigades: [{ id: 2, code: 'WA2', name: 'Druga', active: true, members: [] }], total: 1 });

    const res = await request(app).get('/api/realization/schedule/brigades');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [{ id: 2, code: 'WA2', name: 'Druga' }] });
    expect(getBrigades).toHaveBeenCalledWith({ active: true, limit: 1000 });
  });

  it.each([
    ['post', '/api/realization/orders/5/schedule'],
    ['put', '/api/realization/schedule/7'],
    ['post', '/api/realization/schedule/7/delete'],
  ] as const)('%s %s bez plan zwraca 403', async (method, url) => {
    allow(reader);

    const res = await request(app)[method](url).send({});

    expect(res.status).toBe(403);
    expect(schedule.create).not.toHaveBeenCalled();
    expect(schedule.update).not.toHaveBeenCalled();
    expect(schedule.remove).not.toHaveBeenCalled();
  });

  it.each(['/api/realization/orders/5/schedule', '/api/realization/schedule'])('GET %s bez read zwraca 403', async url => {
    allow({});

    const res = await request(app).get(url);

    expect(res.status).toBe(403);
  });

  it('POST /orders/:id/schedule zwraca 201 i przekazuje treść oraz aktora', async () => {
    allow(planner);
    schedule.create.mockResolvedValue({ id: 7 });

    const res = await request(app).post('/api/realization/orders/5/schedule').send({ brigadeId: 2 });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true, data: { id: 7 } });
    expect(schedule.create).toHaveBeenCalledWith(5, { brigadeId: 2 }, actor);
  });

  it('PUT /schedule/:id i POST /schedule/:id/delete przekazują id i aktora', async () => {
    allow(planner);
    schedule.update.mockResolvedValue({ id: 7 });
    schedule.remove.mockResolvedValue(undefined);

    const updated = await request(app).put('/api/realization/schedule/7').send({ brigadeId: 2 });
    const removed = await request(app).post('/api/realization/schedule/7/delete');

    expect(updated.status).toBe(200);
    expect(schedule.update).toHaveBeenCalledWith(7, { brigadeId: 2 }, actor);
    expect(removed.body).toEqual({ success: true, data: null });
    expect(schedule.remove).toHaveBeenCalledWith(7, actor);
  });

  it('GET /orders/:id/schedule zwraca listę zlecenia', async () => {
    allow(reader);
    schedule.listForOrder.mockResolvedValue([{ id: 7 }]);

    const res = await request(app).get('/api/realization/orders/5/schedule');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [{ id: 7 }] });
    expect(schedule.listForOrder).toHaveBeenCalledWith(5, { id: 1, permissions: reader });
  });

  it('GET /schedule przekazuje brygadę i zakres dat', async () => {
    allow(reader);
    schedule.listForRange.mockResolvedValue([]);

    const res = await request(app).get('/api/realization/schedule')
      .query({ brigadeId: '2', from: '2027-01-01T00:00:00+01:00', to: '2027-02-01T00:00:00+01:00' });

    expect(res.status).toBe(200);
    expect(schedule.listForRange).toHaveBeenCalledWith({
      brigadeId: 2,
      from: new Date('2026-12-31T23:00:00.000Z'),
      to: new Date('2027-01-31T23:00:00.000Z'),
    }, { id: 1, permissions: reader });
  });

  it('GET /schedule bez zakresu dat zwraca 400', async () => {
    allow(reader);

    const res = await request(app).get('/api/realization/schedule');

    expect(res.status).toBe(400);
    expect(schedule.listForRange).not.toHaveBeenCalled();
  });

  it('D-6: trasy odczytu przekazują aktora z ograniczeniem brygadowym do serwisu', async () => {
    allow(worker);
    schedule.listForOrder.mockResolvedValue([]);
    schedule.listForRange.mockResolvedValue([]);

    await request(app).get('/api/realization/orders/5/schedule').expect(200);
    await request(app).get('/api/realization/schedule')
      .query({ from: '2027-01-01T00:00:00+01:00', to: '2027-02-01T00:00:00+01:00' }).expect(200);

    expect(schedule.listForOrder).toHaveBeenCalledWith(5, { id: 1, permissions: worker });
    expect(schedule.listForRange).toHaveBeenCalledWith(expect.anything(), { id: 1, permissions: worker });
  });
});
