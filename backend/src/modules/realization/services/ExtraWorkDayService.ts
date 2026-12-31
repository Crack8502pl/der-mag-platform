import type { DataSource, EntityManager } from 'typeorm';
import { AppDataSource } from '../../../config/database';
import { Brigade } from '../../../entities/Brigade';
import { BrigadeMember } from '../../../entities/BrigadeMember';
import { previousDay, warsawDay } from '../../../utils/warsawDay';
import { domainEventBus, type DomainEventBus, type DomainEventInput } from '../../events/DomainEventBus';
import { recordRealizationAudit } from '../audit';
import { MAX_DB_INTEGER, MIN_REASON_LENGTH, type RealizationActor } from '../contracts';
import { RealizationExtraWorkDay } from '../entities/RealizationExtraWorkDay';
import { RealizationOrder } from '../entities/RealizationOrder';
import { RealizationError } from '../errors';
import { firstDayOfFreeBlock, isFreeDay } from '../logic/holidays';
import { parseIdList, parseIsoDate, parseReason } from '../logic/validation';
import { isBrigadeRestricted } from '../logic/visibility';
import { BrigadeAccessService } from './BrigadeAccessService';

export interface ExtraWorkDayView {
  id: number;
  brigadeMemberId: number;
  memberName: string;
  brigadeId: number;
  brigadeName: string;
  date: string;
  orderId: number;
  reason: string | null;
  late: boolean;
  createdById: number | null;
  createdByName: string | null;
  createdAt: string;
  removedAt: string | null;
  removedById: number | null;
  removedByName: string | null;
  removalReason: string | null;
  removalLate: boolean | null;
}

/** Członek brygady, któremu można dodać dzień. */
export interface ExtraDayCandidate {
  brigadeMemberId: number;
  firstName: string | null;
  lastName: string | null;
  brigadeId: number;
  brigadeName: string;
}

export interface LateExtraDayEvent {
  extraDayId: number;
  action: 'add' | 'remove';
  date: string;
  orderId: number;
  orderNumber: string;
  memberName: string;
  userId: number | null;
  userName: string | null;
  at: string;
  reason: string | null;
}

export interface LateExtraDayReport {
  events: LateExtraDayEvent[];
  /** Liczba dodań po terminie na osobę dodającą. */
  counts: Array<{ userId: number | null; userName: string | null; count: number }>;
}

type ViewRow = Omit<ExtraWorkDayView, 'createdAt' | 'removedAt'> & { createdAt: Date; removedAt: Date | null };
type EventRow = Omit<LateExtraDayEvent, 'at'> & { at: Date };
type Emit = (event: DomainEventInput) => void;

// Termin: najpóźniej tyle dni kalendarzowych przed pierwszym dniem bloku wolnego.
const NOTICE_DAYS = 3;

const ORDER_NOT_FOUND = 'Zlecenie nie istnieje.';
const DUPLICATE = 'Ta osoba ma już dodany ten dzień.';
const UNIQUE_INDEX = 'uq_realization_extra_work_days_active';
const INVALID_DATE = 'Podaj poprawną datę.';
const REASON_REQUIRED = `Po terminie wymagany jest opis (co najmniej ${MIN_REASON_LENGTH} znaków).`;

const nameSql = (alias: string) => `NULLIF(btrim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), '')`;

const VIEW_SQL = `
  SELECT d.id, d.brigade_member_id AS "brigadeMemberId", ${nameSql('mu')} AS "memberName",
         m.brigade_id AS "brigadeId", b.name AS "brigadeName", d.work_date::text AS date,
         d.order_id AS "orderId", d.reason, d.late,
         d.created_by_id AS "createdById", ${nameSql('cu')} AS "createdByName", d.created_at AS "createdAt",
         d.removed_at AS "removedAt", d.removed_by_id AS "removedById", ${nameSql('ru')} AS "removedByName",
         d.removal_reason AS "removalReason", d.removal_late AS "removalLate"
  FROM realization_extra_work_days d
  JOIN brigade_members m ON m.id = d.brigade_member_id
  JOIN brigades b ON b.id = m.brigade_id
  LEFT JOIN users mu ON mu.id = m.user_id
  LEFT JOIN users cu ON cu.id = d.created_by_id
  LEFT JOIN users ru ON ru.id = d.removed_by_id`;

// Dodania i wycofania po terminie jako osobne zdarzenia; zakres dotyczy dnia pracy.
const LATE_SQL = `
  SELECT x.id AS "extraDayId", x.action, d.work_date::text AS date, d.order_id AS "orderId",
         o.order_number AS "orderNumber", ${nameSql('mu')} AS "memberName",
         x.user_id AS "userId", ${nameSql('u')} AS "userName", x.at, x.reason
  FROM (
    SELECT id, 'add' AS action, created_by_id AS user_id, created_at AS at, reason
    FROM realization_extra_work_days WHERE late
    UNION ALL
    SELECT id, 'remove', removed_by_id, removed_at, removal_reason
    FROM realization_extra_work_days WHERE removal_late
  ) x
  JOIN realization_extra_work_days d ON d.id = x.id
  JOIN realization_orders o ON o.id = d.order_id
  JOIN brigade_members m ON m.id = d.brigade_member_id
  LEFT JOIN users mu ON mu.id = m.user_id
  LEFT JOIN users u ON u.id = x.user_id
  WHERE d.work_date BETWEEN $1::date AND $2::date
  ORDER BY x.at, x.id, x.action`;

function invalid(message: string): RealizationError {
  return new RealizationError('VALIDATION_FAILED', message);
}

/** Data kalendarzowa YYYY-MM-DD. */
function parseDay(value: unknown): string {
  parseIsoDate(typeof value === 'string' ? `${value}T00:00Z` : value, INVALID_DATE);
  return value as string;
}

function optionalReason(value: unknown): string | null {
  if (value !== undefined && value !== null && typeof value !== 'string') {
    throw invalid('Nieprawidłowy opis.');
  }
  return (typeof value === 'string' && value.trim()) || null;
}

export class ExtraWorkDayService {
  constructor(
    private readonly dataSource: DataSource = AppDataSource,
    private readonly bus: DomainEventBus = domainEventBus,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Wszystkie dni dodane do zlecenia, także wycofane (historia). */
  async listForOrder(orderId: number, actor?: RealizationActor): Promise<ExtraWorkDayView[]> {
    const restricted = actor !== undefined && isBrigadeRestricted(actor.permissions);
    const access = new BrigadeAccessService(this.dataSource);
    if (restricted && !(await access.visibleOrderIds(actor.id)).includes(orderId)) {
      throw new RealizationError('NOT_FOUND', ORDER_NOT_FOUND);
    }
    if (orderId > MAX_DB_INTEGER || !(await this.dataSource.getRepository(RealizationOrder).findOne({ where: { id: orderId } }))) {
      throw new RealizationError('NOT_FOUND', ORDER_NOT_FOUND);
    }
    const days = await this.load(this.dataSource.manager, 'd.order_id = $1', [orderId]);
    if (!restricted) return days;
    // D-6: tylko dni własnej brygady przypadające na dni przynależności pracownika.
    const own = await access.belongsToBrigadeOn(actor.id, days);
    return days.filter((_, index) => own[index]);
  }

  /** Aktywni członkowie aktywnych brygad, których przynależność jeszcze się nie skończyła. */
  async listCandidates(orderId: number): Promise<ExtraDayCandidate[]> {
    if (orderId > MAX_DB_INTEGER || !(await this.dataSource.getRepository(RealizationOrder).findOne({ where: { id: orderId } }))) {
      throw new RealizationError('NOT_FOUND', ORDER_NOT_FOUND);
    }
    return this.dataSource.query(
      `SELECT m.id AS "brigadeMemberId", u.first_name AS "firstName", u.last_name AS "lastName",
              b.id AS "brigadeId", b.name AS "brigadeName"
       FROM brigade_members m
       JOIN brigades b ON b.id = m.brigade_id
       JOIN users u ON u.id = m.user_id
       WHERE b.active IS TRUE AND m.active IS TRUE AND (m.valid_to IS NULL OR m.valid_to >= $1::date)
       ORDER BY b.name, b.id, u.last_name, u.first_name, m.id`,
      [warsawDay(this.now())],
    );
  }

  async add(orderId: number, input: unknown, actor: RealizationActor): Promise<ExtraWorkDayView> {
    const body = (input ?? {}) as Record<string, unknown>;
    const [brigadeMemberId] = parseIdList([body.brigadeMemberId], 'Wskaż członka brygady.');
    const date = parseDay(body.date);
    const reason = optionalReason(body.reason);

    try {
      return await this.bus.afterCommit(this.dataSource, async (manager, emit) => {
        const order = await this.lockOrder(manager, orderId);
        if (order.status !== 'PLANNED' && order.status !== 'IN_PROGRESS') {
          throw new RealizationError('CONFLICT', 'Zlecenia zakończonego lub anulowanego nie można zmieniać.');
        }
        if (!isFreeDay(date)) {
          throw invalid('Dodatkowy dzień można dodać tylko na sobotę, niedzielę lub święto.');
        }
        if (date < warsawDay(this.now())) {
          throw invalid('Nie można dodać dnia z przeszłości.');
        }
        await this.assertMember(manager, brigadeMemberId, date);
        const late = this.isLate(date);
        if (late) await this.assertLateAllowed(manager, order, actor, reason);

        const repository = manager.getRepository(RealizationExtraWorkDay);
        const existing = await manager.query(
          `SELECT 1 FROM realization_extra_work_days
           WHERE brigade_member_id = $1 AND work_date = $2 AND removed_at IS NULL`,
          [brigadeMemberId, date],
        ) as unknown[];
        if (existing.length > 0) {
          throw new RealizationError('CONFLICT', DUPLICATE);
        }
        const day = await repository.save(repository.create({
          brigadeMemberId, workDate: date, orderId: order.id, reason, late, createdById: actor.id,
        }));
        await this.record(manager, emit, actor, {
          orderId: order.id, extraDayId: day.id, action: 'add', date, late, reason,
        });
        return this.loadOne(manager, day.id);
      });
    } catch (error) {
      // Równoległe dodanie tego samego dnia z innego zlecenia.
      if ((error as { driverError?: { constraint?: string } }).driverError?.constraint === UNIQUE_INDEX) {
        throw new RealizationError('CONFLICT', DUPLICATE);
      }
      throw error;
    }
  }

  /** Wycofanie nie kasuje wiersza; dotyczy zlecenia, do którego dzień dodano. */
  async remove(id: number, input: unknown, actor: RealizationActor): Promise<ExtraWorkDayView> {
    const reason = optionalReason(((input ?? {}) as Record<string, unknown>).reason);

    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      const repository = manager.getRepository(RealizationExtraWorkDay);
      const notFound = new RealizationError('NOT_FOUND', 'Dodatkowy dzień nie istnieje.');
      const found = await repository.findOne({ where: { id } });
      if (!found) throw notFound;
      const order = await this.lockOrder(manager, found.orderId);
      // Ponowny odczyt pod blokadą zlecenia: dzień mógł zostać właśnie wycofany.
      const day = await repository.findOne({ where: { id } });
      if (!day) throw notFound;
      if (day.removedAt) {
        throw new RealizationError('CONFLICT', 'Ten dzień został już wycofany.');
      }
      const late = this.isLate(day.workDate);
      if (late) await this.assertLateAllowed(manager, order, actor, reason);

      await repository.update(day.id, {
        removedAt: this.now(), removedById: actor.id, removalReason: reason, removalLate: late,
      });
      await this.record(manager, emit, actor, {
        orderId: order.id, extraDayId: day.id, action: 'remove', date: day.workDate, late, reason,
      });
      return this.loadOne(manager, day.id);
    });
  }

  async lateReport(filters: { from: unknown; to: unknown }): Promise<LateExtraDayReport> {
    const from = parseDay(filters.from);
    const to = parseDay(filters.to);
    if (to < from) {
      throw invalid('Koniec zakresu nie może być wcześniejszy niż początek.');
    }
    const rows = await this.dataSource.query(LATE_SQL, [from, to]) as EventRow[];
    const counts = new Map<number | null, LateExtraDayReport['counts'][number]>();
    for (const row of rows.filter(item => item.action === 'add')) {
      const entry = counts.get(row.userId) ?? { userId: row.userId, userName: row.userName, count: 0 };
      entry.count += 1;
      counts.set(row.userId, entry);
    }
    return { events: rows.map(row => ({ ...row, at: row.at.toISOString() })), counts: [...counts.values()] };
  }

  private isLate(date: string): boolean {
    let deadline = firstDayOfFreeBlock(date);
    for (let i = 0; i < NOTICE_DAYS; i += 1) deadline = previousDay(deadline);
    return warsawDay(this.now()) > deadline;
  }

  private async assertLateAllowed(
    manager: EntityManager,
    order: RealizationOrder,
    actor: RealizationActor,
    reason: string | null,
  ): Promise<void> {
    if (actor.permissions.all !== true) {
      const [contract] = await manager.query(
        `SELECT project_manager_id AS "projectManagerId" FROM contracts WHERE id = $1`,
        [order.contractId],
      ) as Array<{ projectManagerId: number | null }>;
      if (contract?.projectManagerId !== actor.id) {
        throw new RealizationError('FORBIDDEN', 'Po terminie dni zmienia tylko kierownik projektu albo administrator.');
      }
    }
    parseReason(reason, REASON_REQUIRED);
  }

  private async assertMember(manager: EntityManager, id: number, date: string): Promise<void> {
    const member = await manager.getRepository(BrigadeMember).findOne({ where: { id } });
    if (!member) {
      throw new RealizationError('NOT_FOUND', 'Członek brygady nie istnieje.');
    }
    const brigade = await manager.getRepository(Brigade).findOne({ where: { id: member.brigadeId } });
    if (
      !brigade?.active || !member.active
      || String(member.validFrom) > date || (member.validTo && String(member.validTo) < date)
    ) {
      throw invalid('Ta osoba nie należy w tym dniu do aktywnej brygady.');
    }
  }

  private async lockOrder(manager: EntityManager, id: number): Promise<RealizationOrder> {
    const order = id > MAX_DB_INTEGER ? null : await manager.getRepository(RealizationOrder).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!order) {
      throw new RealizationError('NOT_FOUND', ORDER_NOT_FOUND);
    }
    return order;
  }

  private async load(manager: EntityManager, where: string, parameters: unknown[]): Promise<ExtraWorkDayView[]> {
    const rows = await manager.query(`${VIEW_SQL} WHERE ${where} ORDER BY d.work_date, d.id`, parameters) as ViewRow[];
    return rows.map(row => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      removedAt: row.removedAt?.toISOString() ?? null,
    }));
  }

  private async loadOne(manager: EntityManager, id: number): Promise<ExtraWorkDayView> {
    const [view] = await this.load(manager, 'd.id = $1', [id]);
    return view;
  }

  private async record(
    manager: EntityManager,
    emit: Emit,
    actor: RealizationActor,
    details: {
      orderId: number;
      extraDayId: number;
      action: 'add' | 'remove';
      date: string;
      late: boolean;
      reason: string | null;
    },
  ): Promise<void> {
    await recordRealizationAudit(manager, 'REALIZATION_EXTRA_DAY_CHANGED', actor.id, 'realization_schedule', details);
    emit({
      type: 'REALIZATION_EXTRA_DAY_CHANGED',
      actorId: actor.id,
      subject: { type: 'REALIZATION_ORDER', id: details.orderId },
      payload: details,
    });
  }
}

export const extraWorkDayService = new ExtraWorkDayService();
