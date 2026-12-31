import type { DataSource, EntityManager } from 'typeorm';
import { AppDataSource } from '../../../config/database';
import { domainEventBus, type DomainEventBus } from '../../events/DomainEventBus';
import { recordRealizationAudit } from '../audit';
import type { RealizationActor } from '../contracts';
import { RealizationError } from '../errors';

export interface TypeSettingView {
  systemType: string;
  name: string;
  requiresPrefabrication: boolean;
  linearObject: boolean;
  gpsToleranceM: number | null;
  excluded: boolean;
  updatedAt: string;
}

interface TypeSettingRow {
  systemType: string;
  name: string;
  requiresPrefabrication: boolean;
  linearObject: boolean;
  gpsToleranceM: number | null;
  excluded: boolean;
  updatedAt: Date;
}

interface TypeSettingValues {
  requiresPrefabrication: boolean;
  linearObject: boolean;
  gpsToleranceM: number | null;
  excluded: boolean;
}

const MIN_GPS_TOLERANCE_M = 10;
const MAX_GPS_TOLERANCE_M = 100000;

const SELECT_VIEW = `
  SELECT rts.system_type AS "systemType",
         COALESCE(tt.name, rts.system_type) AS name,
         rts.requires_prefabrication AS "requiresPrefabrication",
         rts.linear_object AS "linearObject",
         rts.gps_tolerance_m AS "gpsToleranceM",
         rts.excluded AS excluded,
         rts.updated_at AS "updatedAt"
  FROM realization_type_settings rts
  LEFT JOIN task_types tt ON tt.code = rts.system_type`;

function invalid(message: string): RealizationError {
  return new RealizationError('VALIDATION_FAILED', message);
}

function parseFlag(value: unknown, message: string): boolean {
  if (typeof value !== 'boolean') {
    throw invalid(message);
  }
  return value;
}

function parseValues(input: unknown): TypeSettingValues {
  const body = typeof input === 'object' && input !== null && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};
  const requiresPrefabrication = parseFlag(body.requiresPrefabrication, 'Wskaż, czy typ wymaga prefabrykacji (tak/nie).');
  const linearObject = parseFlag(body.linearObject, 'Wskaż, czy typ jest obiektem liniowym (tak/nie).');
  const excluded = parseFlag(body.excluded, 'Wskaż, czy typ jest wyłączony z realizacji (tak/nie).');

  if (linearObject) {
    if (body.gpsToleranceM !== undefined && body.gpsToleranceM !== null) {
      throw invalid('Dla obiektu liniowego nie podawaj dopuszczalnej odległości GPS.');
    }
    return { requiresPrefabrication, linearObject, gpsToleranceM: null, excluded };
  }

  const gpsToleranceM = body.gpsToleranceM;
  if (
    typeof gpsToleranceM !== 'number'
    || !Number.isInteger(gpsToleranceM)
    || gpsToleranceM < MIN_GPS_TOLERANCE_M
    || gpsToleranceM > MAX_GPS_TOLERANCE_M
  ) {
    throw invalid('Podaj odległość od 10 do 100 000 m');
  }
  return { requiresPrefabrication, linearObject, gpsToleranceM, excluded };
}

function toView(row: TypeSettingRow): TypeSettingView {
  return {
    systemType: row.systemType,
    name: row.name,
    requiresPrefabrication: row.requiresPrefabrication,
    linearObject: row.linearObject,
    gpsToleranceM: row.gpsToleranceM,
    excluded: row.excluded,
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function sameValues(a: TypeSettingValues, b: TypeSettingValues): boolean {
  return a.requiresPrefabrication === b.requiresPrefabrication
    && a.linearObject === b.linearObject
    && a.gpsToleranceM === b.gpsToleranceM
    && a.excluded === b.excluded;
}

function valuesOf(row: TypeSettingRow): TypeSettingValues {
  return {
    requiresPrefabrication: row.requiresPrefabrication,
    linearObject: row.linearObject,
    gpsToleranceM: row.gpsToleranceM,
    excluded: row.excluded,
  };
}

export class SettingsService {
  constructor(
    private readonly dataSource: DataSource = AppDataSource,
    private readonly bus: DomainEventBus = domainEventBus,
  ) {}

  async listTypes(): Promise<TypeSettingView[]> {
    const rows = await this.dataSource.query(`${SELECT_VIEW} ORDER BY rts.system_type`) as TypeSettingRow[];
    return rows.map(toView);
  }

  async updateType(systemType: string, input: unknown, actor: RealizationActor): Promise<TypeSettingView> {
    const values = parseValues(input);

    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      const [current] = await manager.query(
        `${SELECT_VIEW} WHERE rts.system_type = $1 FOR UPDATE OF rts`,
        [systemType],
      ) as TypeSettingRow[];
      if (!current) {
        throw new RealizationError('NOT_FOUND', 'Nie znaleziono typu systemu.');
      }

      const before = valuesOf(current);
      if (sameValues(before, values)) {
        return toView(current);
      }

      await manager.query(
        `UPDATE realization_type_settings
         SET requires_prefabrication = $2, linear_object = $3, gps_tolerance_m = $4, excluded = $5,
             updated_by_id = $6, updated_at = now()
         WHERE system_type = $1`,
        [systemType, values.requiresPrefabrication, values.linearObject, values.gpsToleranceM, values.excluded, actor.id],
      );

      await recordRealizationAudit(manager, 'REALIZATION_SETTINGS_CHANGED', actor.id, 'realization_settings', {
        systemType,
        before,
        after: values,
      });
      emit({
        type: 'REALIZATION_SETTINGS_CHANGED',
        actorId: actor.id,
        subject: { type: 'REALIZATION_SETTINGS', id: 0 },
        payload: { systemType },
      });

      return this.loadView(manager, systemType);
    });
  }

  private async loadView(manager: Pick<EntityManager, 'query'>, systemType: string): Promise<TypeSettingView> {
    const [row] = await manager.query(`${SELECT_VIEW} WHERE rts.system_type = $1`, [systemType]) as TypeSettingRow[];
    if (!row) {
      throw new RealizationError('NOT_FOUND', 'Nie znaleziono typu systemu.');
    }
    return toView(row);
  }
}

export const realizationSettings = new SettingsService();
