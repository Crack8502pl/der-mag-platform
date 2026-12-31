import { createTestDb, describePostgres, type TestDb } from './realizationTestDb';
import { DomainEventBus } from '../../../src/modules/events/DomainEventBus';
import { ActivityTemplateService } from '../../../src/modules/realization/services/ActivityTemplateService';
import type { RealizationActor } from '../../../src/modules/realization/contracts';

describePostgres('Szablony czynności (R-21)', () => {
  let testDb: TestDb;
  let service: ActivityTemplateService;
  let cctvId: number;
  let smwId: number;
  const actor: RealizationActor = { id: 1, permissions: { realization: { settings: true, read: true } } };

  beforeAll(async () => {
    testDb = await createTestDb('realization_activity_templates');
  });

  beforeEach(async () => {
    await testDb.reset();
    await sql(`INSERT INTO users (id) VALUES (1)`);
    const [cctv] = await sql(`INSERT INTO task_types (name, code, active) VALUES ('Monitoring CCTV', 'CCTV', true) RETURNING id`);
    const [smw] = await sql(`INSERT INTO task_types (name, code, active) VALUES ('Szafa SMW', 'SMW', true) RETURNING id`);
    cctvId = cctv.id;
    smwId = smw.id;
    service = new ActivityTemplateService(testDb.source, new DomainEventBus());
  });

  afterAll(async () => {
    await testDb.destroy();
  });

  function sql(query: string, parameters?: unknown[]) {
    return testDb.source.query(query, parameters);
  }

  const input = (taskTypeId: number, name: string, extra: Record<string, unknown> = {}) => ({
    taskTypeId,
    name,
    description: null,
    requiresPhoto: false,
    minPhotos: 0,
    isMandatory: true,
    ...extra,
  });

  async function auditRows(): Promise<{ details: Record<string, any> }[]> {
    return sql(`SELECT details FROM audit_logs WHERE event_type = $1 ORDER BY id`, ['REALIZATION_SETTINGS_CHANGED']);
  }

  it('create nadaje kolejne sequence w obrębie typu', async () => {
    const first = await service.create(input(cctvId, 'Montaż kamery'), actor);
    const second = await service.create(input(cctvId, 'Próba zasilania'), actor);
    const other = await service.create(input(smwId, 'Montaż szafy'), actor);

    expect(first.sequence).toBe(1);
    expect(second.sequence).toBe(2);
    expect(other.sequence).toBe(1);
    expect(first.active).toBe(true);
  });

  it('create z wymogiem zdjęcia i zerem zdjęć → błąd walidacji', async () => {
    await expect(service.create(input(cctvId, 'Zdjęcie montażu', { requiresPhoto: true, minPhotos: 0 }), actor))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED', status: 400 });
  });

  it('create bez wymogu zdjęcia z liczbą zdjęć → błąd walidacji', async () => {
    await expect(service.create(input(cctvId, 'Montaż kamery', { requiresPhoto: false, minPhotos: 2 }), actor))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED', status: 400 });
  });

  it('create nieistniejącego typu → 404', async () => {
    await expect(service.create(input(999999, 'Montaż kamery'), actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });

  it('update zmienia pola i zapisuje audyt z wartościami przed i po', async () => {
    const created = await service.create(input(cctvId, 'Montaż kamery'), actor);
    const updated = await service.update(created.id, input(cctvId, 'Montaż kamery IP', { requiresPhoto: true, minPhotos: 2 }), actor);

    expect(updated).toMatchObject({ name: 'Montaż kamery IP', requiresPhoto: true, minPhotos: 2, sequence: 1 });
    const rows = await auditRows();
    const update = rows.find(row => row.details.action === 'update');
    expect(update?.details).toMatchObject({
      targetType: 'realization_settings',
      activityTemplateId: created.id,
      before: { name: 'Montaż kamery', minPhotos: 0 },
      after: { name: 'Montaż kamery IP', minPhotos: 2 },
    });
  });

  it('deactivate ukrywa czynność na liście aktywnych i zapisuje audyt', async () => {
    const created = await service.create(input(cctvId, 'Montaż kamery'), actor);
    await service.create(input(cctvId, 'Próba zasilania'), actor);

    const deactivated = await service.deactivate(created.id, actor);

    expect(deactivated.active).toBe(false);
    const active = await service.list(cctvId, false);
    expect(active.map(item => item.name)).toEqual(['Próba zasilania']);
    const all = await service.list(cctvId, true);
    expect(all).toHaveLength(2);
    const rows = await auditRows();
    expect(rows.some(row => row.details.action === 'deactivate' && row.details.activityTemplateId === created.id)).toBe(true);
  });

  it('reorder z brakującym id → błąd walidacji', async () => {
    const first = await service.create(input(cctvId, 'Montaż kamery'), actor);
    await service.create(input(cctvId, 'Próba zasilania'), actor);

    await expect(service.reorder(cctvId, [first.id], actor))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED', status: 400 });
  });

  it('reorder ustawia sequence 1..n w nowej kolejności i zapisuje audyt', async () => {
    const first = await service.create(input(cctvId, 'Montaż kamery'), actor);
    const second = await service.create(input(cctvId, 'Próba zasilania'), actor);

    const reordered = await service.reorder(cctvId, [second.id, first.id], actor);

    expect(reordered.map(item => [item.id, item.sequence])).toEqual([[second.id, 1], [first.id, 2]]);
    const rows = await auditRows();
    expect(rows.some(row => row.details.action === 'reorder')).toBe(true);
  });

  it('coverage pokazuje 0 dla typu bez szablonów i liczbę aktywnych dla pozostałych', async () => {
    const created = await service.create(input(cctvId, 'Montaż kamery'), actor);
    await service.create(input(cctvId, 'Próba zasilania'), actor);
    await service.deactivate(created.id, actor);

    const coverage = await service.coverage();

    expect(coverage.find(row => row.code === 'CCTV')).toMatchObject({ activeTemplates: 1 });
    expect(coverage.find(row => row.code === 'SMW')).toMatchObject({ activeTemplates: 0 });
  });

  it('każda zmiana zapisuje wpis audytu', async () => {
    const created = await service.create(input(cctvId, 'Montaż kamery'), actor);
    await service.update(created.id, input(cctvId, 'Montaż kamery IP'), actor);
    await service.deactivate(created.id, actor);

    const rows = await auditRows();
    expect(rows.map(row => row.details.action)).toEqual(['create', 'update', 'deactivate']);
  });

  it('nieudana walidacja nie zapisuje audytu ani szablonu', async () => {
    await expect(service.create(input(cctvId, 'ab'), actor)).rejects.toThrow('Nazwa czynności musi mieć od 3 do 200 znaków.');

    const rows = await sql(`SELECT id FROM activity_templates`);
    expect(rows).toHaveLength(0);
    expect(await auditRows()).toHaveLength(0);
  });
});
