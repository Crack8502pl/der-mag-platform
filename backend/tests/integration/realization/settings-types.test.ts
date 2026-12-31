import { createTestDb, describePostgres, type TestDb } from './realizationTestDb';
import { DomainEventBus } from '../../../src/modules/events/DomainEventBus';
import { SettingsService } from '../../../src/modules/realization/services/SettingsService';
import type { RealizationActor } from '../../../src/modules/realization/contracts';

describePostgres('Ustawienia typów systemów (R-20)', () => {
  let testDb: TestDb;
  let service: SettingsService;
  const actor: RealizationActor = { id: 1, permissions: { realization: { settings: true } } };

  beforeAll(async () => {
    testDb = await createTestDb('realization_settings_types');
  });

  beforeEach(async () => {
    await testDb.reset();
    await sql(`INSERT INTO users (id) VALUES (1)`);
    await sql(`INSERT INTO task_types (name, code) VALUES ('Monitoring CCTV', 'CCTV')`);
    service = new SettingsService(testDb.source, new DomainEventBus());
  });

  afterAll(async () => {
    await testDb.destroy();
  });

  function sql(query: string, parameters?: unknown[]) {
    return testDb.source.query(query, parameters);
  }

  const cctvInput = { requiresPrefabrication: true, linearObject: false, gpsToleranceM: 300, excluded: false };

  it('zwraca 13 typów z nazwami z task_types albo kodem, gdy brak wpisu', async () => {
    const types = await service.listTypes();

    expect(types).toHaveLength(13);
    expect(types.find(type => type.systemType === 'CCTV')).toMatchObject({ name: 'Monitoring CCTV', gpsToleranceM: 200 });
    expect(types.find(type => type.systemType === 'SMW')).toMatchObject({ name: 'SMW', requiresPrefabrication: true });
  });

  it('zapisuje zmianę CCTV na 300 m i zapisuje audyt z wartościami przed i po', async () => {
    const view = await service.updateType('CCTV', cctvInput, actor);

    expect(view).toMatchObject({ systemType: 'CCTV', gpsToleranceM: 300, linearObject: false, excluded: false });
    const rows = await sql(`SELECT details FROM audit_logs WHERE event_type = $1 ORDER BY id`, ['REALIZATION_SETTINGS_CHANGED']);
    expect(rows).toHaveLength(1);
    expect(rows[0].details).toMatchObject({
      targetType: 'realization_settings',
      systemType: 'CCTV',
      before: { gpsToleranceM: 200, linearObject: false },
      after: { gpsToleranceM: 300, linearObject: false },
    });
    expect(rows[0].details).not.toHaveProperty('orderId');
  });

  it('nie zapisuje audytu, gdy wartości się nie zmieniają', async () => {
    await service.updateType('SSP', { requiresPrefabrication: false, linearObject: false, gpsToleranceM: 200, excluded: false }, actor);

    const rows = await sql(`SELECT id FROM audit_logs WHERE event_type = $1`, ['REALIZATION_SETTINGS_CHANGED']);
    expect(rows).toHaveLength(0);
  });

  it('obiekt liniowy z dopuszczalną odległością GPS → błąd walidacji', async () => {
    await expect(service.updateType('CCTV', { ...cctvInput, linearObject: true }, actor))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED', status: 400 });
  });

  it('tolerancja 5 m → błąd walidacji z komunikatem po polsku', async () => {
    await expect(service.updateType('CCTV', { ...cctvInput, gpsToleranceM: 5 }, actor))
      .rejects.toThrow('Podaj odległość od 10 do 100 000 m');
  });

  it('nieznany typ systemu → 404', async () => {
    await expect(service.updateType('BRAK', cctvInput, actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });

  it('błędne dane nie zmieniają zapisanych ustawień ani audytu', async () => {
    await expect(service.updateType('CCTV', { ...cctvInput, gpsToleranceM: 5 }, actor)).rejects.toThrow();

    const types = await service.listTypes();
    expect(types.find(type => type.systemType === 'CCTV')).toMatchObject({ gpsToleranceM: 200 });
    const rows = await sql(`SELECT id FROM audit_logs WHERE event_type = $1`, ['REALIZATION_SETTINGS_CHANGED']);
    expect(rows).toHaveLength(0);
  });
});
