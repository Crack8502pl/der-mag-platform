import express from 'express';
import request from 'supertest';
import { RealizationError } from '../../../../src/modules/realization/errors';

jest.mock('../../../../src/middleware/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => { req.userId = 1; next(); },
}));
jest.mock('../../../../src/modules/function-groups/services/EffectivePermissionsService', () => ({
  EffectivePermissionsService: { forRequest: jest.fn() },
}));
jest.mock('../../../../src/modules/realization/services/SettingsService', () => ({
  realizationSettings: {
    listTypes: jest.fn(),
    updateType: jest.fn(),
  },
}));

import { EffectivePermissionsService } from '../../../../src/modules/function-groups/services/EffectivePermissionsService';
import { realizationSettings } from '../../../../src/modules/realization/services/SettingsService';
import realizationRoutes from '../../../../src/modules/realization/routes/realization.routes';

const service = realizationSettings as unknown as Record<'listTypes' | 'updateType', jest.Mock>;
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

const body = { requiresPrefabrication: true, linearObject: false, gpsToleranceM: 300, excluded: false };

describe('trasy ustawień typów realizacji', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('GET /settings/types z uprawnieniem read zwraca 200', async () => {
    allow({ realization: { read: true } });
    service.listTypes.mockResolvedValue([{ systemType: 'CCTV' }]);

    const res = await request(app).get('/api/realization/settings/types');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [{ systemType: 'CCTV' }] });
  });

  it('GET /settings/types bez uprawnienia read zwraca 403', async () => {
    allow({ realization: { plan: true } });

    const res = await request(app).get('/api/realization/settings/types');

    expect(res.status).toBe(403);
    expect(service.listTypes).not.toHaveBeenCalled();
  });

  it('PUT /settings/types/:systemType bez uprawnienia settings zwraca 403', async () => {
    allow({ realization: { read: true, plan: true } });

    const res = await request(app).put('/api/realization/settings/types/CCTV').send(body);

    expect(res.status).toBe(403);
    expect(service.updateType).not.toHaveBeenCalled();
  });

  it('PUT /settings/types/:systemType z uprawnieniem settings przekazuje typ, dane i aktora', async () => {
    allow({ realization: { settings: true } });
    service.updateType.mockResolvedValue({ systemType: 'CCTV', gpsToleranceM: 300 });

    const res = await request(app).put('/api/realization/settings/types/CCTV').send(body);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { systemType: 'CCTV', gpsToleranceM: 300 } });
    expect(service.updateType).toHaveBeenCalledWith('CCTV', body, { id: 1, permissions: { realization: { settings: true } } });
  });

  it('błąd walidacji z serwisu daje 400 z kodem', async () => {
    allow({ realization: { settings: true } });
    service.updateType.mockRejectedValue(new RealizationError('VALIDATION_FAILED', 'Podaj odległość od 10 do 100 000 m'));

    const res = await request(app).put('/api/realization/settings/types/CCTV').send({ ...body, gpsToleranceM: 5 });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ success: false, code: 'VALIDATION_FAILED', message: 'Podaj odległość od 10 do 100 000 m' });
  });
});
