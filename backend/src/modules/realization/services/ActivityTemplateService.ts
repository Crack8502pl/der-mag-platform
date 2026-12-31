import type { DataSource, EntityManager } from 'typeorm';
import { AppDataSource } from '../../../config/database';
import { domainEventBus, type DomainEventBus } from '../../events/DomainEventBus';
import { recordRealizationAudit } from '../audit';
import type { RealizationActor } from '../contracts';
import { MAX_DB_INTEGER } from '../contracts';
import { RealizationError } from '../errors';
import { parseIdList } from '../logic/validation';

export interface ActivityTemplateView {
  id: number;
  taskTypeId: number;
  name: string;
  description: string | null;
  sequence: number;
  requiresPhoto: boolean;
  minPhotos: number;
  isMandatory: boolean;
  active: boolean;
}

export interface CoverageRow {
  taskTypeId: number;
  code: string;
  name: string;
  activeTemplates: number;
}

interface TemplateValues {
  name: string;
  description: string | null;
  requiresPhoto: boolean;
  minPhotos: number;
  isMandatory: boolean;
}

const MIN_NAME_LENGTH = 3;
const MAX_NAME_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_MIN_PHOTOS = 20;

const SELECT_TEMPLATE = `
  SELECT at.id AS id,
         at.task_type_id AS "taskTypeId",
         at.name AS name,
         at.description AS description,
         at.sequence AS sequence,
         at.requires_photo AS "requiresPhoto",
         at.min_photos AS "minPhotos",
         at.is_mandatory AS "isMandatory",
         at.active AS active
  FROM activity_templates at`;

function invalid(message: string): RealizationError {
  return new RealizationError('VALIDATION_FAILED', message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseFlag(value: unknown, message: string): boolean {
  if (typeof value !== 'boolean') {
    throw invalid(message);
  }
  return value;
}

function parseTaskTypeId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0 || value > MAX_DB_INTEGER) {
    throw invalid('Wskaż typ zadania.');
  }
  return value;
}

function parseValues(input: unknown): TemplateValues {
  const body = isRecord(input) ? input : {};

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < MIN_NAME_LENGTH || name.length > MAX_NAME_LENGTH) {
    throw invalid('Nazwa czynności musi mieć od 3 do 200 znaków.');
  }

  let description: string | null = null;
  if (body.description !== undefined && body.description !== null) {
    if (typeof body.description !== 'string' || body.description.length > MAX_DESCRIPTION_LENGTH) {
      throw invalid('Opis czynności może mieć najwyżej 2000 znaków.');
    }
    description = body.description.trim() || null;
  }

  const requiresPhoto = parseFlag(body.requiresPhoto, 'Wskaż, czy czynność wymaga zdjęcia (tak/nie).');
  const isMandatory = parseFlag(body.isMandatory, 'Wskaż, czy czynność jest obowiązkowa (tak/nie).');

  const minPhotos = body.minPhotos;
  if (typeof minPhotos !== 'number' || !Number.isInteger(minPhotos) || minPhotos < 0 || minPhotos > MAX_MIN_PHOTOS) {
    throw invalid('Liczba wymaganych zdjęć musi być liczbą od 0 do 20.');
  }
  if (requiresPhoto && minPhotos < 1) {
    throw invalid('Czynność wymagająca zdjęcia musi mieć co najmniej 1 wymagane zdjęcie.');
  }
  if (!requiresPhoto && minPhotos !== 0) {
    throw invalid('Czynność bez wymogu zdjęcia nie może mieć wymaganych zdjęć.');
  }

  return { name, description, requiresPhoto, minPhotos, isMandatory };
}

function toView(row: ActivityTemplateView): ActivityTemplateView {
  return {
    id: Number(row.id),
    taskTypeId: Number(row.taskTypeId),
    name: row.name,
    description: row.description,
    sequence: Number(row.sequence),
    requiresPhoto: row.requiresPhoto,
    minPhotos: Number(row.minPhotos),
    isMandatory: row.isMandatory,
    active: row.active,
  };
}

function valuesOf(view: ActivityTemplateView): TemplateValues {
  return {
    name: view.name,
    description: view.description,
    requiresPhoto: view.requiresPhoto,
    minPhotos: view.minPhotos,
    isMandatory: view.isMandatory,
  };
}

function sameValues(a: TemplateValues, b: TemplateValues): boolean {
  return a.name === b.name
    && a.description === b.description
    && a.requiresPhoto === b.requiresPhoto
    && a.minPhotos === b.minPhotos
    && a.isMandatory === b.isMandatory;
}

export class ActivityTemplateService {
  constructor(
    private readonly dataSource: DataSource = AppDataSource,
    private readonly bus: DomainEventBus = domainEventBus,
  ) {}

  async list(taskTypeId: number, includeInactive: boolean): Promise<ActivityTemplateView[]> {
    const rows = await this.dataSource.query(
      `${SELECT_TEMPLATE}
       WHERE at.task_type_id = $1 AND ($2::boolean OR at.active = true)
       ORDER BY at.sequence, at.id`,
      [taskTypeId, includeInactive],
    ) as ActivityTemplateView[];
    return rows.map(toView);
  }

  async create(input: unknown, actor: RealizationActor): Promise<ActivityTemplateView> {
    const body = isRecord(input) ? input : {};
    const taskTypeId = parseTaskTypeId(body.taskTypeId);
    const values = parseValues(input);

    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      await this.lockActiveTaskType(manager, taskTypeId);

      const [{ maxSequence }] = await manager.query(
        `SELECT COALESCE(MAX(sequence), 0)::int AS "maxSequence" FROM activity_templates WHERE task_type_id = $1`,
        [taskTypeId],
      ) as { maxSequence: number }[];

      const [inserted] = await manager.query(
        `INSERT INTO activity_templates
           (task_type_id, name, description, sequence, parent_id, requires_photo, min_photos, is_mandatory, configuration, active, created_at, updated_at)
         VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, '{}'::jsonb, true, now(), now())
         RETURNING id`,
        [taskTypeId, values.name, values.description, maxSequence + 1, values.requiresPhoto, values.minPhotos, values.isMandatory],
      ) as { id: number }[];

      const view = await this.loadView(manager, inserted.id);
      await recordRealizationAudit(manager, 'REALIZATION_SETTINGS_CHANGED', actor.id, 'realization_settings', {
        activityTemplateId: view.id,
        taskTypeId,
        action: 'create',
        after: view,
      });
      emit({
        type: 'REALIZATION_SETTINGS_CHANGED',
        actorId: actor.id,
        subject: { type: 'REALIZATION_SETTINGS', id: 0 },
        payload: { activityTemplateId: view.id, taskTypeId, action: 'create' },
      });
      return view;
    });
  }

  async update(id: number, input: unknown, actor: RealizationActor): Promise<ActivityTemplateView> {
    const values = parseValues(input);

    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      const before = await this.loadViewForUpdate(manager, id);
      if (!before.active) {
        throw new RealizationError('CONFLICT', 'Czynność jest wyłączona – nie można jej zmienić.');
      }

      if (sameValues(valuesOf(before), values)) {
        return before;
      }

      await manager.query(
        `UPDATE activity_templates
         SET name = $2, description = $3, requires_photo = $4, min_photos = $5, is_mandatory = $6, updated_at = now()
         WHERE id = $1`,
        [id, values.name, values.description, values.requiresPhoto, values.minPhotos, values.isMandatory],
      );

      const after = await this.loadView(manager, id);
      await recordRealizationAudit(manager, 'REALIZATION_SETTINGS_CHANGED', actor.id, 'realization_settings', {
        activityTemplateId: id,
        taskTypeId: after.taskTypeId,
        action: 'update',
        before: valuesOf(before),
        after: valuesOf(after),
      });
      emit({
        type: 'REALIZATION_SETTINGS_CHANGED',
        actorId: actor.id,
        subject: { type: 'REALIZATION_SETTINGS', id: 0 },
        payload: { activityTemplateId: id, taskTypeId: after.taskTypeId, action: 'update' },
      });
      return after;
    });
  }

  async deactivate(id: number, actor: RealizationActor): Promise<ActivityTemplateView> {
    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      const before = await this.loadViewForUpdate(manager, id);
      if (!before.active) {
        return before;
      }

      await manager.query(
        `UPDATE activity_templates SET active = false, updated_at = now() WHERE id = $1`,
        [id],
      );

      const after = await this.loadView(manager, id);
      await recordRealizationAudit(manager, 'REALIZATION_SETTINGS_CHANGED', actor.id, 'realization_settings', {
        activityTemplateId: id,
        taskTypeId: after.taskTypeId,
        action: 'deactivate',
        before: { active: true },
        after: { active: false },
      });
      emit({
        type: 'REALIZATION_SETTINGS_CHANGED',
        actorId: actor.id,
        subject: { type: 'REALIZATION_SETTINGS', id: 0 },
        payload: { activityTemplateId: id, taskTypeId: after.taskTypeId, action: 'deactivate' },
      });
      return after;
    });
  }

  async reorder(taskTypeId: number, ids: unknown, actor: RealizationActor): Promise<ActivityTemplateView[]> {
    const newOrder = parseIdList(ids, 'Podaj wszystkie aktywne czynności typu w nowej kolejności.');

    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      await this.lockActiveTaskType(manager, taskTypeId);

      const activeRows = await manager.query(
        `${SELECT_TEMPLATE} WHERE at.task_type_id = $1 AND at.active = true ORDER BY at.sequence, at.id FOR UPDATE OF at`,
        [taskTypeId],
      ) as ActivityTemplateView[];
      const currentIds = activeRows.map(row => Number(row.id));

      const activeSet = new Set(currentIds);
      if (newOrder.length !== currentIds.length || !newOrder.every(id => activeSet.has(id))) {
        throw invalid('Podaj wszystkie aktywne czynności typu w nowej kolejności.');
      }
      if (currentIds.every((id, index) => id === newOrder[index])) {
        return activeRows.map(toView);
      }

      for (const [index, id] of newOrder.entries()) {
        await manager.query(
          `UPDATE activity_templates SET sequence = $2, updated_at = now() WHERE id = $1`,
          [id, index + 1],
        );
      }

      await recordRealizationAudit(manager, 'REALIZATION_SETTINGS_CHANGED', actor.id, 'realization_settings', {
        activityTemplateId: null,
        taskTypeId,
        action: 'reorder',
        before: { ids: currentIds },
        after: { ids: newOrder },
      });
      emit({
        type: 'REALIZATION_SETTINGS_CHANGED',
        actorId: actor.id,
        subject: { type: 'REALIZATION_SETTINGS', id: 0 },
        payload: { taskTypeId, action: 'reorder' },
      });

      const reordered = await manager.query(
        `${SELECT_TEMPLATE} WHERE at.task_type_id = $1 AND at.active = true ORDER BY at.sequence, at.id`,
        [taskTypeId],
      ) as ActivityTemplateView[];
      return reordered.map(toView);
    });
  }

  async coverage(): Promise<CoverageRow[]> {
    const rows = await this.dataSource.query(
      `SELECT tt.id AS "taskTypeId",
              tt.code AS code,
              tt.name AS name,
              COUNT(at.id) FILTER (WHERE at.active = true)::int AS "activeTemplates"
       FROM task_types tt
       LEFT JOIN activity_templates at ON at.task_type_id = tt.id
       WHERE tt.active = true
       GROUP BY tt.id, tt.code, tt.name
       ORDER BY tt.name, tt.id`,
    ) as CoverageRow[];
    return rows.map(row => ({
      taskTypeId: Number(row.taskTypeId),
      code: row.code,
      name: row.name,
      activeTemplates: Number(row.activeTemplates),
    }));
  }

  private async lockActiveTaskType(manager: EntityManager, taskTypeId: number): Promise<void> {
    const rows = await manager.query(
      `SELECT id FROM task_types WHERE id = $1 AND active = true FOR UPDATE`,
      [taskTypeId],
    ) as { id: number }[];
    if (rows.length === 0) {
      throw new RealizationError('NOT_FOUND', 'Nie znaleziono aktywnego typu zadania.');
    }
  }

  private async loadViewForUpdate(manager: EntityManager, id: number): Promise<ActivityTemplateView> {
    const [row] = await manager.query(`${SELECT_TEMPLATE} WHERE at.id = $1 FOR UPDATE OF at`, [id]) as ActivityTemplateView[];
    if (!row) {
      throw new RealizationError('NOT_FOUND', 'Nie znaleziono czynności.');
    }
    return toView(row);
  }

  private async loadView(manager: Pick<EntityManager, 'query'>, id: number): Promise<ActivityTemplateView> {
    const [row] = await manager.query(`${SELECT_TEMPLATE} WHERE at.id = $1`, [id]) as ActivityTemplateView[];
    if (!row) {
      throw new RealizationError('NOT_FOUND', 'Nie znaleziono czynności.');
    }
    return toView(row);
  }
}

export const activityTemplates = new ActivityTemplateService();
