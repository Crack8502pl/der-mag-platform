import express from 'express';
import request from 'supertest';

jest.mock('../../../../src/middleware/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => { req.userId = 1; next(); },
}));
jest.mock('../../../../src/modules/function-groups/services/EffectivePermissionsService', () => ({
  EffectivePermissionsService: { forRequest: jest.fn() },
}));
jest.mock('../../../../src/modules/realization/services/ExtraWorkDayService', () => ({
  extraWorkDayService: {
    listForOrder: jest.fn(), listCandidates: jest.fn(), add: jest.fn(), remove: jest.fn(), lateReport: jest.fn(),
  },
}));

import { EffectivePermissionsService } from '../../../../src/modules/function-groups/services/EffectivePermissionsService';
import { extraWorkDayService } from '../../../../src/modules/realization/services/ExtraWorkDayService';
import realizationRoutes from '../../../../src/modules/realization/routes/realization.routes';

const service = extraWorkDayService as unknown as
  Record<'listForOrder' | 'listCandidates' | 'add' | 'remove' | 'lateReport', jest.Mock>;
const allow = (permissions: object) => (EffectivePermissionsService.forRequest as jest.Mock)
  .mockResolvedValue({ userId: 1, roleName: 'x', rolePermissions: permissions, permissions, functionGroups: [] });

const planner = { realization: { plan: true, read: true } };
const actor = { id: 1, permissions: planner };

const app = express();
app.use(express.json());
app.use('/api/realization', realizationRoutes);

describe('trasy dodatkowych dni pracy', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    ['post', '/api/realization/orders/5/extra-days', { realization: { read: true } }],
    ['post', '/api/realization/extra-days/7/remove', { realization: { read: true } }],
    ['get', '/api/realization/orders/5/extra-days', {}],
    ['get', '/api/realization/orders/5/extra-days/candidates', { realization: { read: true, execute: true } }],
    ['get', '/api/realization/extra-days/late', planner],
    ['get', '/api/realization/extra-days/late', { realization: { read: true, plan: true, report: true } }],
  ] as const)('%s %s bez uprawnienia zwraca 403', async (method, url, permissions) => {
    allow(permissions);

    const res = await request(app)[method](url);

    expect(res.status).toBe(403);
    for (const mock of Object.values(service)) expect(mock).not.toHaveBeenCalled();
  });

  it('dodanie zwraca 201, wycofanie 200; przekazują id, treść i aktora', async () => {
    allow(planner);
    service.add.mockResolvedValue({ id: 7 });
    service.remove.mockResolvedValue({ id: 7 });

    const added = await request(app).post('/api/realization/orders/5/extra-days').send({ brigadeMemberId: 2 });
    const removed = await request(app).post('/api/realization/extra-days/7/remove').send({ reason: 'x' });

    expect(added.status).toBe(201);
    expect(removed.status).toBe(200);
    expect(service.add).toHaveBeenCalledWith(5, { brigadeMemberId: 2 }, actor);
    expect(service.remove).toHaveBeenCalledWith(7, { reason: 'x' }, actor);
  });

  it('kandydaci: planista dostaje listę dla zlecenia', async () => {
    allow(planner);
    const candidates = [{ brigadeMemberId: 2, firstName: 'Jan', lastName: 'Monter', brigadeId: 1, brigadeName: 'Alfa' }];
    service.listCandidates.mockResolvedValue(candidates);

    const res = await request(app).get('/api/realization/orders/5/extra-days/candidates').expect(200);

    expect(res.body.data).toEqual(candidates);
    expect(service.listCandidates).toHaveBeenCalledWith(5);
  });

  it('lista zlecenia i raport po terminie przekazują parametry', async () => {
    allow({ realization: { read: true, lateReport: true } });
    service.listForOrder.mockResolvedValue([]);
    service.lateReport.mockResolvedValue({ events: [], counts: [] });

    await request(app).get('/api/realization/orders/5/extra-days').expect(200);
    await request(app).get('/api/realization/extra-days/late?from=2027-01-01&to=2027-01-31').expect(200);

    expect(service.listForOrder).toHaveBeenCalledWith(5, { id: 1, permissions: { realization: { read: true, lateReport: true } } });
    expect(service.lateReport).toHaveBeenCalledWith({ from: '2027-01-01', to: '2027-01-31' });
  });

  it('D-6: pracownik z ograniczeniem brygadowym nie widzi raportu, a lista dostaje aktora', async () => {
    const permissions = { realization: { read: true, execute: true, lateReport: true } };
    allow(permissions);
    service.listForOrder.mockResolvedValue([]);

    const list = await request(app).get('/api/realization/orders/5/extra-days');
    const report = await request(app).get('/api/realization/extra-days/late');

    expect(list.status).toBe(200);
    expect(report.body.data).toEqual({ events: [], counts: [] });
    expect(service.listForOrder).toHaveBeenCalledWith(5, { id: 1, permissions });
    expect(service.lateReport).not.toHaveBeenCalled();
  });
});
