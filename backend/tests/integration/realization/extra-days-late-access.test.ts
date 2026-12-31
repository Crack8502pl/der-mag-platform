import express from 'express';
import request from 'supertest';
import { createTestDb, describePostgres, type TestDb } from './realizationTestDb';

jest.mock('../../../src/middleware/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => { req.userId = 1; req.roleName = req.headers['x-role']; next(); },
}));
jest.mock('../../../src/modules/function-groups/services/EffectivePermissionsService', () => ({
  EffectivePermissionsService: { forRequest: jest.fn() },
}));

import { AppDataSource } from '../../../src/config/database';
import { AddRealizationLateReportPermission1798632000006 } from '../../../src/migrations/20261231_add_realization_late_report_permission';
import { EffectivePermissionsService } from '../../../src/modules/function-groups/services/EffectivePermissionsService';
import realizationRoutes from '../../../src/modules/realization/routes/realization.routes';
import { DatabaseSeeder } from '../../../src/services/DatabaseSeeder';

const app = express();
app.use(express.json());
app.use('/api/realization', realizationRoutes);

// Uprawnienia ról na istniejącym serwerze sprzed tej zmiany.
const EXISTING_ROLES: Record<string, object> = {
  admin: { all: true },
  management_board: { realization: { read: true, report: true }, contracts: { read: true } },
  manager: { realization: { read: true, plan: true, verifyTime: true, settings: true, report: true } },
  coordinator: { realization: { read: true, plan: true, report: true } },
  worker: { realization: { read: true, execute: true } },
  viewer: { realization: { read: true } },
};

const EXPECTED: [string, number][] = [
  ['admin', 200], ['management_board', 200], ['manager', 403], ['coordinator', 403], ['worker', 403], ['viewer', 403],
];

describePostgres('Dostęp do raportu „po terminie” według roli', () => {
  let testDb: TestDb;
  const migration = new AddRealizationLateReportPermission1798632000006();

  beforeAll(async () => {
    testDb = await createTestDb('realization_late_access');
  });

  beforeEach(async () => {
    await testDb.reset();
    (EffectivePermissionsService.forRequest as jest.Mock).mockImplementation(async (req: { roleName: string }) => {
      const permissions = (await rolePermissions())[req.roleName];
      return { userId: 1, roleName: req.roleName, rolePermissions: permissions, permissions, functionGroups: [] };
    });
  });

  afterAll(async () => {
    await testDb.destroy();
  });

  async function rolePermissions(): Promise<Record<string, any>> {
    const rows = await testDb.source.query(`SELECT name, permissions FROM roles`);
    return Object.fromEntries(rows.map((row: { name: string; permissions: object }) => [row.name, row.permissions]));
  }

  async function insertExistingRoles() {
    for (const [name, permissions] of Object.entries(EXISTING_ROLES)) {
      await testDb.source.query(`INSERT INTO roles (name, permissions) VALUES ($1, $2)`, [name, JSON.stringify(permissions)]);
    }
  }

  async function run(operation: 'up' | 'down') {
    const runner = testDb.source.createQueryRunner();
    try {
      await migration[operation](runner);
    } finally {
      await runner.release();
    }
  }

  async function expectAccess() {
    for (const [role, status] of EXPECTED) {
      const res = await request(app).get('/api/realization/extra-days/late?from=2027-01-01&to=2027-01-31').set('x-role', role);
      expect({ role, status: res.status }).toEqual({ role, status });
    }
  }

  it('migracja jest na liście', () => {
    expect(AppDataSource.options.migrations).toContain(AddRealizationLateReportPermission1798632000006);
  });

  it('istniejąca baza: migracja daje dostęp tylko zarządowi i adminowi, nie zmienia report', async () => {
    await insertExistingRoles();

    await run('up');
    await run('up');

    expect(await rolePermissions()).toEqual({
      ...EXISTING_ROLES,
      management_board: { realization: { read: true, report: true, lateReport: true }, contracts: { read: true } },
    });
    await expectAccess();

    await run('down');
    expect(await rolePermissions()).toEqual(EXISTING_ROLES);
  });

  it('nowa instalacja: role z seedera dają ten sam dostęp', async () => {
    await (DatabaseSeeder as unknown as { seedRoles(): Promise<void> }).seedRoles();

    await expectAccess();
  });
});
