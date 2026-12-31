import type { DataSource, EntityManager } from 'typeorm';
import { AppDataSource } from '../../../config/database';
import { BrigadeMember } from '../../../entities/BrigadeMember';
import { warsawDay } from '../../../utils/warsawDay';
import { isHoliday, isoWeekday } from '../logic/holidays';

export interface BrigadeAccessOptions {
  /** Tylko brygady aktywne (zapis pracy); odczyt obejmuje też archiwum brygad nieaktywnych. */
  activeBrigadesOnly?: boolean;
}

interface BrigadeAccess {
  orderIds: number[];
  orderTaskIds: number[];
  entryIds: number[];
}

interface EntryRow {
  id: number;
  orderId: number;
  orderTaskId: number | null;
  brigadeId: number;
  startsAt: Date;
  endsAt: Date;
  taskRemoved: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Dni kalendarzowe wpisu w Europe/Warsaw; koniec o północy nie obejmuje następnego dnia. */
export function entryDays(startsAt: Date, endsAt: Date): string[] {
  const last = warsawDay(new Date(endsAt.getTime() - 1));
  const days: string[] = [];
  for (let day = warsawDay(startsAt); day <= last; day = new Date(Date.parse(day) + DAY_MS).toISOString().slice(0, 10)) {
    days.push(day);
  }
  return days;
}

/** Niewycofane dodatkowe dni członków jako klucze `id:YYYY-MM-DD`. */
export async function loadExtraDayKeys(manager: EntityManager, memberIds: number[]): Promise<Set<string>> {
  const rows = await manager.query(
    `SELECT brigade_member_id AS "memberId", work_date::text AS day
     FROM realization_extra_work_days
     WHERE removed_at IS NULL AND brigade_member_id = ANY($1::int[])`,
    [memberIds],
  ) as Array<{ memberId: number; day: string }>;
  return new Set(rows.map(({ memberId, day }) => `${memberId}:${day}`));
}

/**
 * Reguła R-27d: członek (aktywny, w okresie valid_from–valid_to) należy do brygady w dniu D, gdy D jest w jego
 * workDays i nie jest świętem albo ma na D niewycofany dodatkowy dzień.
 */
export function belongsOn(member: BrigadeMember, day: string, extraDayKeys: Set<string>): boolean {
  return member.active === true
    && String(member.validFrom) <= day
    && (!member.validTo || String(member.validTo) >= day)
    && (extraDayKeys.has(`${member.id}:${day}`)
      // Święto wypadające w tygodniu też jest wolne; weekend z workDays – nie.
      || (member.workDays?.includes(isoWeekday(day)) === true && !isHoliday(day)));
}

/** D-6: co widzi pracownik na podstawie harmonogramu swoich brygad. */
export class BrigadeAccessService {
  constructor(private readonly dataSource: DataSource = AppDataSource) {}

  async visibleOrderIds(userId: number, options: BrigadeAccessOptions = {}): Promise<number[]> {
    return (await this.load(userId, options)).orderIds;
  }

  /** Identyfikatory zadań zlecenia (realization_order_tasks), bez usuniętych. */
  async visibleOrderTaskIds(userId: number, options: BrigadeAccessOptions = {}): Promise<number[]> {
    return (await this.load(userId, options)).orderTaskIds;
  }

  /** Nieusunięte wpisy własnych brygad z co najmniej jednym dniem przynależności. */
  async visibleScheduleEntryIds(userId: number, options: BrigadeAccessOptions = {}): Promise<number[]> {
    return (await this.load(userId, options)).entryIds;
  }

  /** Dla każdej pary (brygada, dzień): czy użytkownik należy w tym dniu do tej brygady. */
  async belongsToBrigadeOn(userId: number, items: Array<{ brigadeId: number; date: string }>): Promise<boolean[]> {
    const { members, extraDayKeys } = await this.loadMemberships(userId, {});
    return items.map(({ brigadeId, date }) =>
      members.some(member => member.brigadeId === brigadeId && belongsOn(member, date, extraDayKeys)));
  }

  private async loadMemberships(userId: number, options: BrigadeAccessOptions) {
    const manager = this.dataSource.manager;
    let members = await manager.getRepository(BrigadeMember).find({ where: { userId, active: true } });
    if (options.activeBrigadesOnly) {
      const active = await manager.query(
        `SELECT id FROM brigades WHERE active IS TRUE AND id = ANY($1::int[])`,
        [members.map(member => member.brigadeId)],
      ) as Array<{ id: number }>;
      const activeIds = new Set(active.map(brigade => brigade.id));
      members = members.filter(member => activeIds.has(member.brigadeId));
    }
    const extraDayKeys = await loadExtraDayKeys(manager, members.map(member => member.id));
    return { members, extraDayKeys };
  }

  private async load(userId: number, options: BrigadeAccessOptions): Promise<BrigadeAccess> {
    const manager = this.dataSource.manager;
    const { members, extraDayKeys } = await this.loadMemberships(userId, options);
    const rows = await manager.query(
      `SELECT e.id, e.order_id AS "orderId", e.order_task_id AS "orderTaskId", e.brigade_id AS "brigadeId",
              e.starts_at AS "startsAt", e.ends_at AS "endsAt",
              ot.status IS NOT DISTINCT FROM 'REMOVED' AS "taskRemoved"
       FROM realization_schedule_entries e
       LEFT JOIN realization_order_tasks ot ON ot.id = e.order_task_id
       WHERE e.deleted_at IS NULL AND e.brigade_id = ANY($1::int[])`,
      [members.map(member => member.brigadeId)],
    ) as EntryRow[];
    const own = rows.filter(row => entryDays(row.startsAt, row.endsAt).some(day =>
      members.some(member => member.brigadeId === row.brigadeId && belongsOn(member, day, extraDayKeys))));

    // D-2: wpis usuniętego zadania zostaje w historii, ale sam nie daje dostępu do zlecenia.
    const granting = own.filter(row => !row.taskRemoved);
    const wholeOrderIds = granting.filter(row => row.orderTaskId === null).map(row => row.orderId);
    const orderTasks = await manager.query(
      `SELECT id FROM realization_order_tasks
       WHERE status <> 'REMOVED' AND (order_id = ANY($1::int[]) OR id = ANY($2::int[]))`,
      [wholeOrderIds, granting.flatMap(row => (row.orderTaskId === null ? [] : [row.orderTaskId]))],
    ) as Array<{ id: number }>;

    return {
      orderIds: [...new Set(granting.map(row => row.orderId))],
      orderTaskIds: orderTasks.map(task => task.id),
      entryIds: own.map(row => row.id),
    };
  }
}
