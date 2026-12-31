import express from 'express';
import request from 'supertest';
import { RealizationError } from '../../../../src/modules/realization/errors';

jest.mock('../../../../src/middleware/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => { req.userId = 1; next(); },
}));
jest.mock('../../../../src/modules/function-groups/services/EffectivePermissionsService', () => ({
  EffectivePermissionsService: { forRequest: jest.fn() },
}));
jest.mock('../../../../src/modules/realization/services/ActivityTemplateService', () => ({
  activityTemplates: {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    deactivate: jest.fn(),
    reorder: jest.fn(),
    coverage: jest.fn(),
  },
}));
jest.mock('../../../../src/modules/realization/services/SettingsService', () => ({
  realizationSettings: { listTypes: jest.fn(), updateType: jest.fn() },
}));

import { EffectivePermissionsService } from '../../../../src/modules/function-groups/services/EffectivePermissionsService';
import { activityTemplates } from '../../../../src/modules/realization/services/ActivityTemplateService';
import realizationRoutes from '../../../../src/modules/realization/routes/realization.routes';

const service = activityTemplates as unknown as Record<'list' | 'create' | 'update' | 'deactivate' | 'reorder' | 'coverage', jest.Mock>;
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

const base = '/api/realization/settings';
const body = { taskTypeId: 3, name: 'Montaż kamery', description: null, requiresPhoto: true, minPhotos: 2, isMandatory: true };

describe('trasy szablonów czynności realizacji', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('GET /settings/activity-templates z read zwraca listę i przekazuje typ oraz includeInactive', async () => {
    allow({ realization: { read: true } });
    service.list.mockResolvedValue([{ id: 7, name: 'Montaż kamery' }]);

    const res = await request(app).get(`${base}/activity-templates?taskTypeId=3&includeInactive=true`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [{ id: 7, name: 'Montaż kamery' }] });
    expect(service.list).toHaveBeenCalledWith(3, true);
  });

  it('GET /settings/activity-templates bez read zwraca 403 i nie woła serwisu', async () => {
    allow({ realization: { plan: true } });

    const res = await request(app).get(`${base}/activity-templates?taskTypeId=3`);

    expect(res.status).toBe(403);
    expect(service.list).not.toHaveBeenCalled();
  });

  it('POST /settings/activity-templates bez settings zwraca 403 i nie woła serwisu', async () => {
    allow({ realization: { read: true, plan: true } });

    const res = await request(app).post(`${base}/activity-templates`).send(body);

    expect(res.status).toBe(403);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('POST /settings/activity-templates z settings tworzy czynność (201) i przekazuje dane oraz aktora', async () => {
    allow({ realization: { settings: true } });
    service.create.mockResolvedValue({ id: 7, sequence: 1 });

    const res = await request(app).post(`${base}/activity-templates`).send(body);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true, data: { id: 7, sequence: 1 } });
    expect(service.create).toHaveBeenCalledWith(body, { id: 1, permissions: { realization: { settings: true } } });
  });

  it('PUT /settings/activity-templates/:id bez settings zwraca 403 i nie woła serwisu', async () => {
    allow({ realization: { read: true } });

    const res = await request(app).put(`${base}/activity-templates/7`).send(body);

    expect(res.status).toBe(403);
    expect(service.update).not.toHaveBeenCalled();
  });

  it('PUT /settings/activity-templates/:id z settings przekazuje id jako liczbę, dane i aktora', async () => {
    allow({ realization: { settings: true } });
    service.update.mockResolvedValue({ id: 7, name: 'Montaż kamery' });

    const res = await request(app).put(`${base}/activity-templates/7`).send(body);

    expect(res.status).toBe(200);
    expect(service.update).toHaveBeenCalledWith(7, body, { id: 1, permissions: { realization: { settings: true } } });
  });

  it('POST /settings/activity-templates/:id/deactivate bez settings zwraca 403 i nie woła serwisu', async () => {
    allow({ realization: { read: true } });

    const res = await request(app).post(`${base}/activity-templates/7/deactivate`);

    expect(res.status).toBe(403);
    expect(service.deactivate).not.toHaveBeenCalled();
  });

  it('POST /settings/activity-templates/:id/deactivate z settings wyłącza czynność', async () => {
    allow({ realization: { settings: true } });
    service.deactivate.mockResolvedValue({ id: 7, active: false });

    const res = await request(app).post(`${base}/activity-templates/7/deactivate`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { id: 7, active: false } });
    expect(service.deactivate).toHaveBeenCalledWith(7, { id: 1, permissions: { realization: { settings: true } } });
  });

  it('POST /settings/activity-templates/reorder bez settings zwraca 403 i nie woła serwisu', async () => {
    allow({ realization: { read: true } });

    const res = await request(app).post(`${base}/activity-templates/reorder`).send({ taskTypeId: 3, ids: [2, 1] });

    expect(res.status).toBe(403);
    expect(service.reorder).not.toHaveBeenCalled();
  });

  it('POST /settings/activity-templates/reorder z settings wywołuje reorder, a nie deactivate', async () => {
    allow({ realization: { settings: true } });
    service.reorder.mockResolvedValue([{ id: 2, sequence: 1 }, { id: 1, sequence: 2 }]);

    const res = await request(app).post(`${base}/activity-templates/reorder`).send({ taskTypeId: 3, ids: [2, 1] });

    expect(res.status).toBe(200);
    expect(service.reorder).toHaveBeenCalledWith(3, [2, 1], { id: 1, permissions: { realization: { settings: true } } });
    expect(service.deactivate).not.toHaveBeenCalled();
    expect(service.update).not.toHaveBeenCalled();
  });

  it('PUT /settings/activity-templates/reorder nie trafia w update (/:id) z id "reorder"', async () => {
    allow({ realization: { settings: true } });

    const res = await request(app).put(`${base}/activity-templates/reorder`).send(body);

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ success: false, code: 'VALIDATION_FAILED' });
    expect(service.update).not.toHaveBeenCalled();
  });

  it('GET /settings/coverage z read zwraca pokrycie', async () => {
    allow({ realization: { read: true } });
    service.coverage.mockResolvedValue([{ taskTypeId: 3, code: 'CCTV', name: 'Monitoring CCTV', activeTemplates: 0 }]);

    const res = await request(app).get(`${base}/coverage`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [{ taskTypeId: 3, code: 'CCTV', name: 'Monitoring CCTV', activeTemplates: 0 }] });
  });

  it('GET /settings/coverage bez read zwraca 403 i nie woła serwisu', async () => {
    allow({ realization: { settings: true } });

    const res = await request(app).get(`${base}/coverage`);

    expect(res.status).toBe(403);
    expect(service.coverage).not.toHaveBeenCalled();
  });

  it('błąd z serwisu daje odpowiedź z kodem RealizationError', async () => {
    allow({ realization: { settings: true } });
    service.reorder.mockRejectedValue(new RealizationError('VALIDATION_FAILED', 'Podaj wszystkie aktywne czynności typu w nowej kolejności.'));

    const res = await request(app).post(`${base}/activity-templates/reorder`).send({ taskTypeId: 3, ids: [2] });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ success: false, code: 'VALIDATION_FAILED' });
  });
});
