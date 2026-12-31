import { In, type DataSource, type EntityManager } from 'typeorm';
import { AppDataSource } from '../../../config/database';
import { Brigade } from '../../../entities/Brigade';
import { BrigadeMember } from '../../../entities/BrigadeMember';
import { warsawDay } from '../../../utils/warsawDay';
import { domainEventBus, type DomainEventBus, type DomainEventInput } from '../../events/DomainEventBus';
import { recordRealizationAudit } from '../audit';
import { MAX_DB_INTEGER, type RealizationActor } from '../contracts';
import { RealizationOrder } from '../entities/RealizationOrder';
import { RealizationOrderTask } from '../entities/RealizationOrderTask';
import { RealizationScheduleEntry } from '../entities/RealizationScheduleEntry';
import { RealizationError } from '../errors';
import { isHoliday, isoWeekday } from '../logic/holidays';
import { parseIdList, parseIsoDate } from '../logic/validation';

export interface ScheduleEntryView {
  id: number;
  orderId: number;
  orderNumber: string;
  orderTaskId: number | null;
  taskNumber: string | null;
  brigadeId: number;
  brigadeName: string;
  brigadeCode: string;
  startsAt: string;
  endsAt: string;
  note: string | null;
  conflicts: number[];
  /** D-2: zlecenie anulowane albo zadanie usunięte ze zlecenia. */
  inactive: boolean;
  /** D-4: brygada nieaktywna – wpis tylko do odczytu. */
  archived: boolean;
  /** Dni wpisu (YYYY-MM-DD), w które żaden członek brygady nie pracuje. */
  daysWithoutMembers: string[];
}

type ScheduleRow = Omit<ScheduleEntryView, 'startsAt' | 'endsAt' | 'daysWithoutMembers'> & { startsAt: Date; endsAt: Date };

type EntryData = Pick<RealizationScheduleEntry, 'orderTaskId' | 'brigadeId' | 'startsAt' | 'endsAt' | 'note'>;

type Emit = (event: DomainEventInput) => void;

const DAY_MS = 24 * 60 * 60 * 1000;
// Jak ograniczenie chk_realization_schedule_range: 14 dób po 24 godziny.
const MAX_ENTRY_MS = 14 * DAY_MS;
// Dni kalendarzowe w strefie Europe/Warsaw, więc zmiana czasu nie ma wpływu.
const MAX_RANGE_DAYS = 62;

const ENTRY_NOT_FOUND = 'Wpis harmonogramu nie istnieje.';
const ORDER_NOT_FOUND = 'Zlecenie nie istnieje.';
const ORDER_CLOSED = 'Zlecenia zakończonego lub anulowanego nie można zmieniać.';
const TASK_REMOVED = 'Zadanie usunięte ze zlecenia.';
const BRIGADE_ARCHIVED = 'Wpis archiwalny – brygada jest nieaktywna.';

const inactiveSql = (order: string, orderTask: string) =>
  `(${order}.status = 'CANCELLED' OR ${orderTask}.status IS NOT DISTINCT FROM 'REMOVED')`;

const VIEW_SQL = `
  SELECT e.id, e.order_id AS "orderId", o.order_number AS "orderNumber",
         e.order_task_id AS "orderTaskId", t.task_number AS "taskNumber",
         e.brigade_id AS "brigadeId", b.name AS "brigadeName", b.code AS "brigadeCode",
         e.starts_at AS "startsAt", e.ends_at AS "endsAt", e.note,
         ${inactiveSql('o', 'ot')} AS inactive,
         b.active IS NOT TRUE AS archived,
         ARRAY(
           SELECT other.id
           FROM realization_schedule_entries other
           JOIN realization_orders oo ON oo.id = other.order_id
           LEFT JOIN realization_order_tasks oot ON oot.id = other.order_task_id
           WHERE NOT ${inactiveSql('o', 'ot')}
             AND NOT ${inactiveSql('oo', 'oot')}
             AND other.id <> e.id AND other.brigade_id = e.brigade_id AND other.deleted_at IS NULL
             AND other.starts_at < e.ends_at AND other.ends_at > e.starts_at
           ORDER BY other.starts_at, other.id
         ) AS conflicts
  FROM realization_schedule_entries e
  JOIN realization_orders o ON o.id = e.order_id
  JOIN brigades b ON b.id = e.brigade_id
  LEFT JOIN realization_order_tasks ot ON ot.id = e.order_task_id
  LEFT JOIN tasks t ON t.id = ot.task_id
  WHERE e.deleted_at IS NULL`;

function invalid(message: string): RealizationError {
  return new RealizationError('VALIDATION_FAILED', message);
}

/** Dni kalendarzowe wpisu; koniec o północy nie obejmuje następnego dnia. */
function entryDays(startsAt: Date, endsAt: Date): string[] {
  const last = warsawDay(new Date(endsAt.getTime() - 1));
  const days: string[] = [];
  for (let day = warsawDay(startsAt); day <= last; day = new Date(Date.parse(day) + DAY_MS).toISOString().slice(0, 10)) {
    days.push(day);
  }
  return days;
}

function parseEntry(input: unknown): EntryData {
  const body = (input ?? {}) as Record<string, unknown>;
  const [brigadeId] = parseIdList([body.brigadeId], 'Wskaż brygadę.');
  const orderTaskId = body.orderTaskId === undefined || body.orderTaskId === null
    ? null
    : parseIdList([body.orderTaskId], 'Nieprawidłowe zadanie zlecenia.')[0];
  const startsAt = parseIsoDate(body.startsAt, 'Podaj poprawną datę i godzinę rozpoczęcia.');
  const endsAt = parseIsoDate(body.endsAt, 'Podaj poprawną datę i godzinę zakończenia.');
  if (endsAt.getTime() <= startsAt.getTime()) {
    throw invalid('Koniec musi być późniejszy niż początek.');
  }
  if (endsAt.getTime() - startsAt.getTime() > MAX_ENTRY_MS) {
    throw invalid('Wpis może trwać najwyżej 14 dni.');
  }
  if (body.note !== undefined && body.note !== null && typeof body.note !== 'string') {
    throw invalid('Nieprawidłowa notatka.');
  }
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  return { orderTaskId, brigadeId, startsAt, endsAt, note: note || null };
}

/** Pola wpisu zapisywane w audycie jako stan przed i po zmianie. */
function snapshot({ orderTaskId, brigadeId, startsAt, endsAt, note }: EntryData) {
  return { orderTaskId, brigadeId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), note };
}

export class ScheduleService {
  constructor(
    private readonly dataSource: DataSource = AppDataSource,
    private readonly bus: DomainEventBus = domainEventBus,
  ) {}

  /** Wszystkie nieusunięte wpisy zlecenia, także nieaktywne (historia). */
  async listForOrder(orderId: number): Promise<ScheduleEntryView[]> {
    if (orderId > MAX_DB_INTEGER || !(await this.dataSource.getRepository(RealizationOrder).findOne({ where: { id: orderId } }))) {
      throw new RealizationError('NOT_FOUND', ORDER_NOT_FOUND);
    }
    return this.load(this.dataSource.manager, 'e.order_id = $1', [orderId]);
  }

  /** Wpisy przecinające zakres, bez anulowanych zleceń i usuniętych zadań. */
  async listForRange(filters: { brigadeId?: number; from: Date; to: Date }): Promise<ScheduleEntryView[]> {
    const { brigadeId, from, to } = filters;
    if (to.getTime() <= from.getTime()) {
      throw invalid('Koniec zakresu musi być późniejszy niż początek.');
    }
    const days = (Date.parse(warsawDay(to)) - Date.parse(warsawDay(from))) / DAY_MS;
    if (days > MAX_RANGE_DAYS) {
      throw invalid('Zakres dat może obejmować najwyżej 62 dni.');
    }
    const parameters: unknown[] = [from, to];
    let where = `e.starts_at < $2 AND e.ends_at > $1 AND NOT ${inactiveSql('o', 'ot')}`;
    if (brigadeId !== undefined) {
      parameters.push(brigadeId);
      where += ' AND e.brigade_id = $3';
    }
    return this.load(this.dataSource.manager, where, parameters);
  }

  async create(orderId: number, input: unknown, actor: RealizationActor): Promise<ScheduleEntryView> {
    const data = parseEntry(input);

    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      const order = await this.lockOrder(manager, orderId);
      this.assertOrderOpen(order);
      await this.assertReferences(manager, order.id, data);

      const repository = manager.getRepository(RealizationScheduleEntry);
      const entry = await repository.save(repository.create({ ...data, orderId: order.id, createdById: actor.id }));
      await this.record(manager, emit, actor, entry, { action: 'create', after: snapshot(data) });
      return this.loadOne(manager, entry.id);
    });
  }

  /** Zastępuje cały wpis: pominięte zadanie oznacza całe zlecenie, pominięta notatka ją usuwa. */
  async update(id: number, input: unknown, actor: RealizationActor): Promise<ScheduleEntryView> {
    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      const { entry, order } = await this.lockEditableEntry(manager, id);
      const data = parseEntry(input);
      await this.assertReferences(manager, order.id, data);

      const before = snapshot(entry);
      await manager.getRepository(RealizationScheduleEntry).update(entry.id, data);
      await this.record(manager, emit, actor, entry, { action: 'update', before, after: snapshot(data) });
      return this.loadOne(manager, entry.id);
    });
  }

  async remove(id: number, actor: RealizationActor): Promise<void> {
    await this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      const { entry } = await this.lockEditableEntry(manager, id);
      await manager.getRepository(RealizationScheduleEntry).update(entry.id, {
        deletedAt: new Date(),
        deletedById: actor.id,
      });
      await this.record(manager, emit, actor, entry, { action: 'delete', before: snapshot(entry) });
    });
  }

  private async load(manager: EntityManager, where: string, parameters: unknown[]): Promise<ScheduleEntryView[]> {
    const rows = await manager.query(`${VIEW_SQL} AND ${where} ORDER BY e.starts_at, e.id`, parameters) as ScheduleRow[];
    const daysWithoutMembers = await this.findDaysWithoutMembers(manager, rows);
    return rows.map((row, index) => ({
      ...row,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      daysWithoutMembers: daysWithoutMembers[index],
    }));
  }

  /**
   * Reguła R-27d: członek (aktywny, w okresie valid_from–valid_to) pracuje w dniu D, gdy D jest w jego
   * workDays i nie jest świętem albo ma na D niewycofany dodatkowy dzień.
   */
  private async findDaysWithoutMembers(manager: EntityManager, rows: ScheduleRow[]): Promise<string[][]> {
    if (rows.length === 0) return [];
    const members = await manager.getRepository(BrigadeMember).find({
      where: { brigadeId: In([...new Set(rows.map(row => row.brigadeId))]), active: true },
    });
    const extraDays = await manager.query(
      `SELECT brigade_member_id AS "memberId", work_date::text AS day
       FROM realization_extra_work_days
       WHERE removed_at IS NULL AND brigade_member_id = ANY($1::int[])`,
      [members.map(member => member.id)],
    ) as Array<{ memberId: number; day: string }>;
    const extra = new Set(extraDays.map(({ memberId, day }) => `${memberId}:${day}`));

    return rows.map(row => entryDays(row.startsAt, row.endsAt).filter(day => !members.some(member =>
      member.brigadeId === row.brigadeId
      && String(member.validFrom) <= day
      && (!member.validTo || String(member.validTo) >= day)
      && (extra.has(`${member.id}:${day}`)
        // Święto wypadające w tygodniu też jest wolne; weekend z workDays – nie.
        || (member.workDays?.includes(isoWeekday(day)) === true && !isHoliday(day))))));
  }

  private async loadOne(manager: EntityManager, id: number): Promise<ScheduleEntryView> {
    const [view] = await this.load(manager, 'e.id = $1', [id]);
    return view;
  }

  private async record(
    manager: EntityManager,
    emit: Emit,
    actor: RealizationActor,
    entry: RealizationScheduleEntry,
    change: { action: 'create' | 'update' | 'delete'; before?: object; after?: object },
  ): Promise<void> {
    const details = { orderId: entry.orderId, entryId: entry.id, action: change.action };
    await recordRealizationAudit(manager, 'REALIZATION_SCHEDULE_CHANGED', actor.id, 'realization_schedule', {
      ...details,
      ...change,
    });
    emit({
      type: 'REALIZATION_SCHEDULE_CHANGED',
      actorId: actor.id,
      subject: { type: 'REALIZATION_SCHEDULE', id: entry.id },
      payload: details,
    });
  }

  private async lockOrder(manager: EntityManager, id: number): Promise<RealizationOrder> {
    const order = await manager.getRepository(RealizationOrder).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!order) {
      throw new RealizationError('NOT_FOUND', ORDER_NOT_FOUND);
    }
    return order;
  }

  private assertOrderOpen(order: RealizationOrder): void {
    if (order.status !== 'PLANNED' && order.status !== 'IN_PROGRESS') {
      throw new RealizationError('CONFLICT', ORDER_CLOSED);
    }
  }

  /**
   * Blokuje zlecenie i zwraca wpis, który wolno zmienić: nieusunięty, aktywnej brygady,
   * w otwartym zleceniu i niedotyczący usuniętego zadania (historia zostaje bez zmian).
   */
  private async lockEditableEntry(
    manager: EntityManager,
    id: number,
  ): Promise<{ entry: RealizationScheduleEntry; order: RealizationOrder }> {
    const repository = manager.getRepository(RealizationScheduleEntry);
    const found = await repository.findOne({ where: { id } });
    if (!found) {
      throw new RealizationError('NOT_FOUND', ENTRY_NOT_FOUND);
    }
    const order = await this.lockOrder(manager, found.orderId);
    // Ponowny odczyt pod blokadą zlecenia: wpis mógł zostać właśnie usunięty.
    const entry = await repository.findOne({ where: { id } });
    if (!entry || entry.deletedAt) {
      throw new RealizationError('NOT_FOUND', ENTRY_NOT_FOUND);
    }
    const brigade = await manager.getRepository(Brigade).findOne({ where: { id: entry.brigadeId } });
    if (!brigade?.active) {
      throw new RealizationError('CONFLICT', BRIGADE_ARCHIVED);
    }
    this.assertOrderOpen(order);
    if (entry.orderTaskId !== null) {
      const orderTask = await manager.getRepository(RealizationOrderTask).findOne({ where: { id: entry.orderTaskId } });
      if (orderTask?.status === 'REMOVED') {
        throw new RealizationError('CONFLICT', TASK_REMOVED);
      }
    }
    return { entry, order };
  }

  private async assertReferences(manager: EntityManager, orderId: number, data: EntryData): Promise<void> {
    const brigade = await manager.getRepository(Brigade).findOne({ where: { id: data.brigadeId } });
    if (!brigade) {
      throw new RealizationError('NOT_FOUND', 'Brygada nie istnieje.');
    }
    if (!brigade.active) {
      throw invalid('Brygada nieaktywna');
    }
    if (data.orderTaskId === null) {
      return;
    }
    const orderTask = await manager.getRepository(RealizationOrderTask).findOne({ where: { id: data.orderTaskId } });
    if (!orderTask || orderTask.orderId !== orderId) {
      throw invalid('Zadanie nie należy do tego zlecenia.');
    }
    if (orderTask.status === 'REMOVED') {
      throw invalid(TASK_REMOVED);
    }
  }
}

export const scheduleService = new ScheduleService();
