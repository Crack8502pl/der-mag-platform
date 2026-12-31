import type { DataSource, EntityManager } from 'typeorm';
import { AppDataSource } from '../../../config/database';
import { Contract } from '../../../entities/Contract';
import { domainEventBus, type DomainEventBus } from '../../events/DomainEventBus';
import { recordRealizationAudit } from '../audit';
import {
  MAX_DB_INTEGER,
  MIN_REASON_LENGTH,
  ORDER_STATUS_LABELS,
  type OrderStatus,
  type OrderTaskStatus,
  type RealizationActor,
} from '../contracts';
import { RealizationError } from '../errors';
import { computeOrderProgress, computeTaskProgress } from '../logic/progress';
import { RealizationOrder } from '../entities/RealizationOrder';
import { isBrigadeRestricted } from '../logic/visibility';
import { BrigadeAccessService } from './BrigadeAccessService';

export interface OrderInput {
  contractId?: unknown;
  title?: unknown;
  description?: unknown;
  plannedStartAt?: unknown;
  plannedEndAt?: unknown;
}

export interface OrderListItem {
  id: number;
  orderNumber: string;
  contractId: number;
  contractNumber: string | null;
  contractName: string | null;
  title: string;
  status: OrderStatus;
  statusLabel: string;
  plannedStartAt: string | null;
  plannedEndAt: string | null;
  taskCount: number;
  progressPercent: number;
}

interface OrderTaskRow {
  orderId: number;
  orderTaskId: number;
  orderTaskStatus: OrderTaskStatus;
  activitiesTotal: number;
  activitiesCompleted: number;
}

const MAX_DESCRIPTION_LENGTH = 4000;
const MIN_TITLE_LENGTH = 3;
const MAX_TITLE_LENGTH = 200;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/;
const CANCELLED_BY_ORDER_REASON = 'Anulowano zlecenie';

function parsePositiveInteger(value: unknown, message: string): number {
  const parsed = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value;
  if (typeof parsed !== 'number' || !Number.isSafeInteger(parsed) || parsed <= 0 || parsed > MAX_DB_INTEGER) {
    throw new RealizationError('VALIDATION_FAILED', message);
  }
  return parsed;
}

function parseTitle(value: unknown): string {
  if (typeof value !== 'string') {
    throw new RealizationError('VALIDATION_FAILED', `Tytuł zlecenia musi mieć od ${MIN_TITLE_LENGTH} do ${MAX_TITLE_LENGTH} znaków.`);
  }
  const title = value.trim();
  if (title.length < MIN_TITLE_LENGTH || title.length > MAX_TITLE_LENGTH) {
    throw new RealizationError('VALIDATION_FAILED', `Tytuł zlecenia musi mieć od ${MIN_TITLE_LENGTH} do ${MAX_TITLE_LENGTH} znaków.`);
  }
  return title;
}

function parseDescription(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new RealizationError('VALIDATION_FAILED', `Opis może mieć maksymalnie ${MAX_DESCRIPTION_LENGTH} znaków.`);
  }
  const description = value.trim();
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    throw new RealizationError('VALIDATION_FAILED', `Opis może mieć maksymalnie ${MAX_DESCRIPTION_LENGTH} znaków.`);
  }
  return description.length > 0 ? description : null;
}

function parseOptionalDate(value: unknown, label: string): Date | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const match = typeof value === 'string' ? ISO_DATE_PATTERN.exec(value) : null;
  if (typeof value !== 'string' || !match || Number.isNaN(Date.parse(value))) {
    throw new RealizationError('VALIDATION_FAILED', `${label} ma niepoprawny format daty.`);
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const calendarDate = new Date(0);
  calendarDate.setUTCFullYear(year, month - 1, day);
  if (calendarDate.getUTCFullYear() !== year || calendarDate.getUTCMonth() !== month - 1 || calendarDate.getUTCDate() !== day) {
    throw new RealizationError('VALIDATION_FAILED', `${label} ma niepoprawny format daty.`);
  }
  return new Date(value);
}

function assertDateOrder(start: Date | null, end: Date | null): void {
  if (start && end && end.getTime() < start.getTime()) {
    throw new RealizationError('VALIDATION_FAILED', 'Data zakończenia nie może być wcześniejsza niż data rozpoczęcia.');
  }
}

function parseReason(value: unknown): string {
  const reason = typeof value === 'string' ? value.trim() : '';
  if (reason.length < MIN_REASON_LENGTH) {
    throw new RealizationError('VALIDATION_FAILED', `Podaj powód anulowania (co najmniej ${MIN_REASON_LENGTH} znaków).`);
  }
  return reason;
}

function snapshot(order: RealizationOrder) {
  return {
    title: order.title,
    description: order.description,
    plannedStartAt: order.plannedStartAt ? order.plannedStartAt.toISOString() : null,
    plannedEndAt: order.plannedEndAt ? order.plannedEndAt.toISOString() : null,
  };
}

export class RealizationOrderService {
  constructor(
    private readonly dataSource: DataSource = AppDataSource,
    private readonly bus: DomainEventBus = domainEventBus,
  ) {}

  async create(input: OrderInput, actor: RealizationActor): Promise<RealizationOrder> {
    const contractId = parsePositiveInteger(input.contractId, 'Identyfikator kontraktu musi być dodatnią liczbą całkowitą.');
    const title = parseTitle(input.title);
    const description = parseDescription(input.description);
    const plannedStartAt = parseOptionalDate(input.plannedStartAt, 'Data rozpoczęcia');
    const plannedEndAt = parseOptionalDate(input.plannedEndAt, 'Data zakończenia');
    assertDateOrder(plannedStartAt, plannedEndAt);

    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      const contract = await manager.getRepository(Contract).findOne({ where: { id: contractId } });
      if (!contract) {
        throw new RealizationError('NOT_FOUND', 'Kontrakt nie istnieje.');
      }

      const [{ n, y }] = await manager.query(
        `SELECT nextval('realization_order_seq') AS n, to_char(now(), 'YYYY') AS y`,
      ) as Array<{ n: string | number; y: string }>;
      const orderNumber = `RZ-${y}-${String(n).padStart(5, '0')}`;

      const order = await manager.getRepository(RealizationOrder).save(
        manager.getRepository(RealizationOrder).create({
          orderNumber,
          contractId,
          title,
          description,
          status: 'PLANNED',
          plannedStartAt,
          plannedEndAt,
          createdById: actor.id,
        }),
      );

      await recordRealizationAudit(manager, 'REALIZATION_ORDER_CREATED', actor.id, 'realization_order', {
        orderId: order.id,
        orderNumber,
        contractId,
        title,
      });
      emit({
        type: 'REALIZATION_ORDER_CREATED',
        actorId: actor.id,
        subject: { type: 'REALIZATION_ORDER', id: order.id },
        payload: { orderId: order.id, orderNumber, contractId },
      });
      return order;
    });
  }

  async list(filters: { contractId?: number; status?: OrderStatus }, actor?: RealizationActor): Promise<OrderListItem[]> {
    // D-6: pracownik widzi tylko zlecenia i zadania z harmonogramu swoich brygad; null = bez ograniczenia.
    let visibleOrders: number[] | null = null;
    let visibleTasks: Set<number> | null = null;
    if (actor && isBrigadeRestricted(actor.permissions)) {
      const access = new BrigadeAccessService(this.dataSource);
      visibleOrders = await access.visibleOrderIds(actor.id);
      visibleTasks = new Set(await access.visibleOrderTaskIds(actor.id));
    }
    const rows = await this.dataSource.query(
      `SELECT o.id, o.order_number AS "orderNumber", o.contract_id AS "contractId",
              c.contract_number AS "contractNumber", c.custom_name AS "contractName",
              o.title, o.status, o.planned_start_at AS "plannedStartAt", o.planned_end_at AS "plannedEndAt"
       FROM realization_orders o
       LEFT JOIN contracts c ON c.id = o.contract_id
       WHERE ($1::int IS NULL OR o.contract_id = $1)
         AND ($2::varchar IS NULL OR o.status = $2)
         AND ($3::int[] IS NULL OR o.id = ANY($3::int[]))
       ORDER BY o.created_at DESC, o.id DESC`,
      [filters.contractId ?? null, filters.status ?? null, visibleOrders],
    ) as Array<{
      id: number;
      orderNumber: string;
      contractId: number;
      contractNumber: string | null;
      contractName: string | null;
      title: string;
      status: OrderStatus;
      plannedStartAt: Date | null;
      plannedEndAt: Date | null;
    }>;

    if (rows.length === 0) {
      return [];
    }

    const taskRows = await this.dataSource.query(
      `SELECT ot.order_id AS "orderId", ot.id AS "orderTaskId", ot.status AS "orderTaskStatus",
              COUNT(a.id)::int AS "activitiesTotal",
              (COUNT(a.id) FILTER (WHERE a.is_completed))::int AS "activitiesCompleted"
       FROM realization_order_tasks ot
       LEFT JOIN task_activities a ON a.task_id = ot.task_id
       WHERE ot.order_id = ANY($1::int[])
       GROUP BY ot.id, ot.order_id, ot.status`,
      [rows.map(row => row.id)],
    ) as OrderTaskRow[];

    return rows.map(row => {
      const tasks = taskRows
        .filter(task => task.orderId === row.id && (!visibleTasks || visibleTasks.has(task.orderTaskId)))
        .map(task => ({
          orderTaskStatus: task.orderTaskStatus,
          progress: computeTaskProgress(task),
        }));
      return {
        id: row.id,
        orderNumber: row.orderNumber,
        contractId: row.contractId,
        contractNumber: row.contractNumber,
        contractName: row.contractName,
        title: row.title,
        status: row.status,
        statusLabel: ORDER_STATUS_LABELS[row.status],
        plannedStartAt: row.plannedStartAt ? new Date(row.plannedStartAt).toISOString() : null,
        plannedEndAt: row.plannedEndAt ? new Date(row.plannedEndAt).toISOString() : null,
        taskCount: tasks.filter(task => task.orderTaskStatus !== 'REMOVED').length,
        progressPercent: computeOrderProgress(tasks),
      };
    });
  }

  async getById(id: number): Promise<RealizationOrder> {
    const order = await this.dataSource.getRepository(RealizationOrder).findOne({ where: { id } });
    if (!order) {
      throw new RealizationError('NOT_FOUND', 'Zlecenie nie istnieje.');
    }
    return order;
  }

  async update(id: number, input: OrderInput, actor: RealizationActor): Promise<RealizationOrder> {
    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      const order = await this.lockOrder(manager, id);
      if (order.status !== 'PLANNED' && order.status !== 'IN_PROGRESS') {
        throw new RealizationError('CONFLICT', 'Zlecenia zakończonego lub anulowanego nie można zmieniać.');
      }

      const before = snapshot(order);
      const title = input.title === undefined ? order.title : parseTitle(input.title);
      const description = input.description === undefined ? order.description : parseDescription(input.description);
      const plannedStartAt = input.plannedStartAt === undefined
        ? order.plannedStartAt
        : parseOptionalDate(input.plannedStartAt, 'Data rozpoczęcia');
      const plannedEndAt = input.plannedEndAt === undefined
        ? order.plannedEndAt
        : parseOptionalDate(input.plannedEndAt, 'Data zakończenia');
      assertDateOrder(plannedStartAt, plannedEndAt);

      order.title = title;
      order.description = description;
      order.plannedStartAt = plannedStartAt;
      order.plannedEndAt = plannedEndAt;
      const saved = await manager.getRepository(RealizationOrder).save(order);

      await recordRealizationAudit(manager, 'REALIZATION_ORDER_UPDATED', actor.id, 'realization_order', {
        orderId: saved.id,
        before,
        after: snapshot(saved),
      });
      emit({
        type: 'REALIZATION_ORDER_UPDATED',
        actorId: actor.id,
        subject: { type: 'REALIZATION_ORDER', id: saved.id },
        payload: { orderId: saved.id },
      });
      return saved;
    });
  }

  async cancel(id: number, reason: unknown, actor: RealizationActor): Promise<RealizationOrder> {
    const cancelReason = parseReason(reason);

    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      const order = await this.lockOrder(manager, id);
      if (order.status === 'COMPLETED' || order.status === 'CANCELLED') {
        throw new RealizationError('CONFLICT', 'Zlecenia zakończonego lub anulowanego nie można zmieniać.');
      }
      if (order.status !== 'PLANNED') {
        throw new RealizationError('CONFLICT', 'Nie można anulować zlecenia z rozpoczętymi pracami.');
      }

      const [{ started }] = await manager.query(
        `SELECT COUNT(*)::int AS started FROM realization_order_tasks
         WHERE order_id = $1 AND status NOT IN ('PLANNED', 'REMOVED')`,
        [id],
      ) as Array<{ started: number }>;
      if (started > 0) {
        throw new RealizationError('CONFLICT', 'Nie można anulować zlecenia z rozpoczętymi pracami.');
      }

      const [{ planned }] = await manager.query(
        `SELECT COUNT(*)::int AS planned FROM realization_order_tasks WHERE order_id = $1 AND status = 'PLANNED'`,
        [id],
      ) as Array<{ planned: number }>;
      await manager.query(
        `UPDATE realization_order_tasks
         SET status = 'REMOVED', removed_at = now(), removed_reason = $2
         WHERE order_id = $1 AND status = 'PLANNED'`,
        [id, CANCELLED_BY_ORDER_REASON],
      );

      order.status = 'CANCELLED';
      order.cancelledReason = cancelReason;
      const saved = await manager.getRepository(RealizationOrder).save(order);

      await recordRealizationAudit(manager, 'REALIZATION_ORDER_CANCELLED', actor.id, 'realization_order', {
        orderId: saved.id,
        orderNumber: saved.orderNumber,
        reason: cancelReason,
        removedTaskCount: planned,
      });
      emit({
        type: 'REALIZATION_ORDER_CANCELLED',
        actorId: actor.id,
        subject: { type: 'REALIZATION_ORDER', id: saved.id },
        payload: { orderId: saved.id, orderNumber: saved.orderNumber },
      });
      return saved;
    });
  }

  private async lockOrder(manager: EntityManager, id: number): Promise<RealizationOrder> {
    const order = await manager.getRepository(RealizationOrder).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!order) {
      throw new RealizationError('NOT_FOUND', 'Zlecenie nie istnieje.');
    }
    return order;
  }
}

export const realizationOrders = new RealizationOrderService();
