import type { DataSource, EntityManager } from 'typeorm';
import { AppDataSource } from '../../../config/database';
import { activeMembers } from '../../function-groups/services/FunctionGroupService';
import {
  AUXILIARY_TASK_TYPES,
  ORDER_STATUS_LABELS,
  ORDER_TASK_STATUS_LABELS,
  PARTY_FUNCTION_KEYS,
  type OrderTaskStatus,
  type RealizationActor,
  type ReleaseKind,
} from '../contracts';
import { RealizationOrder } from '../entities/RealizationOrder';
import { RealizationError } from '../errors';
import { computeOrderProgress, computeTaskProgress, type TaskProgress } from '../logic/progress';
import { computeReadiness, STAGE_LABELS, type ReadinessInput, type RealizationStage } from '../logic/readiness';
import { isBrigadeRestricted } from '../logic/visibility';
import { BrigadeAccessService } from './BrigadeAccessService';
import { OrderTaskService, type ShortageInfo } from './OrderTaskService';

export interface CandidateTaskView { taskId: number; taskNumber: string; }

export interface ShortageView {
  completionItemId: number;
  materialName: string;
  substitute: string | null;
  accepted: boolean;
  supplemented: boolean;
  canSupplement: boolean;
  /** zadania podsystemu, których dotyczy brak; puste po akceptacji */
  candidateTasks: CandidateTaskView[];
}

export interface OrderTaskView {
  orderTaskId: number;
  taskId: number;
  taskNumber: string;
  title: string;
  location: string | null;
  systemType: string | null;
  status: OrderTaskStatus;
  statusLabel: string;
  stage: RealizationStage;
  stageLabel: string;
  ready: boolean;
  noLogistics: boolean;
  missing: string[];
  warnings: string[];
  canRelease: boolean;
  shortages: ShortageView[];
  release: { kind: ReleaseKind; reason: string; releasedAt: string; releasedBy: string | null } | null;
  activitiesTotal: number;
  activitiesCompleted: number;
  progressPercent: number;
  noActivities: boolean;
  syncError: string | null;
}

export interface OrderDetail {
  order: RealizationOrder & { contractNumber: string | null; contractName: string | null; statusLabel: string };
  progressPercent: number;
  tasks: OrderTaskView[];
}

export interface AvailableTaskView {
  taskId: number;
  taskNumber: string;
  title: string;
  systemType: string | null;
  stage: RealizationStage;
  stageLabel: string;
  missing: string[];
}

interface OrderTaskRow {
  orderTaskId: number;
  taskId: number;
  taskNumber: string;
  title: string;
  location: string | null;
  orderTaskStatus: OrderTaskStatus;
  releaseKind: ReleaseKind | null;
  releaseReason: string | null;
  releasedAt: Date | null;
  releasedById: number | null;
  syncError: string | null;
}

interface AvailableTaskRow {
  taskId: number;
  taskNumber: string;
  title: string;
  logisticsType: string | null;
  logisticsStatus: string | null;
}

interface BuiltTask {
  view: OrderTaskView;
  progress: TaskProgress;
}

export class OrderDetailService {
  constructor(
    private readonly dataSource: DataSource = AppDataSource,
    private readonly orderTaskService: OrderTaskService = new OrderTaskService(dataSource),
  ) {}

  async getDetail(orderId: number, actor: RealizationActor): Promise<OrderDetail> {
    const manager = this.dataSource.manager;
    // D-6: pracownik widzi tylko zlecenie i zadania z harmonogramu swoich brygad.
    let visibleTasks: Set<number> | null = null;
    let order = await manager.getRepository(RealizationOrder).findOne({ where: { id: orderId } });
    if (order && isBrigadeRestricted(actor.permissions)) {
      const access = new BrigadeAccessService(this.dataSource);
      if ((await access.visibleOrderIds(actor.id)).includes(order.id)) {
        visibleTasks = new Set(await access.visibleOrderTaskIds(actor.id));
      } else {
        order = null;
      }
    }
    if (!order) {
      throw new RealizationError('NOT_FOUND', 'Zlecenie nie istnieje.');
    }

    const [contract] = await manager.query(
      `SELECT contract_number AS "contractNumber", custom_name AS "contractName" FROM contracts WHERE id = $1`,
      [order.contractId],
    ) as Array<{ contractNumber: string | null; contractName: string | null }>;

    const allRows = await manager.query(
      `SELECT ot.id AS "orderTaskId", ot.task_id AS "taskId", t.task_number AS "taskNumber", t.title, t.location,
              ot.status AS "orderTaskStatus", ot.release_kind AS "releaseKind", ot.release_reason AS "releaseReason",
              ot.released_at AS "releasedAt", ot.released_by_id AS "releasedById", ot.sync_error AS "syncError"
       FROM realization_order_tasks ot
       JOIN tasks t ON t.id = ot.task_id
       WHERE ot.order_id = $1 AND ot.status <> 'REMOVED'
       ORDER BY t.task_number, ot.id`,
      [orderId],
    ) as OrderTaskRow[];
    const rows = visibleTasks ? allRows.filter(row => visibleTasks.has(row.orderTaskId)) : allRows;
    const taskIds = rows.map(row => row.taskId);

    const logistics = await this.orderTaskService.loadLogisticsInput(manager, taskIds);
    const shortages = await this.orderTaskService.loadShortages(manager, taskIds);
    const systemTypes = await this.loadSystemTypes(manager, taskIds);
    const activities = await this.loadActivityCounts(manager, taskIds);
    const releasers = await this.loadUserNames(manager, rows.flatMap(row => (row.releasedById === null ? [] : [row.releasedById])));
    const candidates = await this.loadCandidates(manager, shortages, visibleTasks ? new Set(taskIds) : null);
    const approver = await this.orderTaskService.approverRole(manager, actor, order.contractId);
    const canPlan = actor.permissions.all === true || actor.permissions.realization?.plan === true;
    const canSupplementMember = await this.isSupplementMember(actor.id);

    const built: BuiltTask[] = rows.map(row => {
      const logisticsInput = logistics.get(row.taskId)!;
      const shortageList = shortages.get(row.taskId) ?? [];
      const readinessRelease = row.releaseKind && row.releaseReason && row.releasedAt
        ? { kind: row.releaseKind, reason: row.releaseReason }
        : null;
      const readiness = computeReadiness({
        ...logisticsInput,
        orderTaskStatus: row.orderTaskStatus,
        release: readinessRelease,
        shortages: shortageList,
      } satisfies ReadinessInput);

      const activity = activities.get(row.taskId) ?? { total: 0, completed: 0 };
      const progress = computeTaskProgress({
        orderTaskStatus: row.orderTaskStatus,
        activitiesTotal: activity.total,
        activitiesCompleted: activity.completed,
      });

      const hasUnaccepted = shortageList.some(shortage => !shortage.accepted);
      const cancelled = logisticsInput.subsystemTaskStatus === 'CANCELLED';
      const releaseBlocked = row.orderTaskStatus === 'PLANNED' && cancelled;
      const canRelease = !releaseBlocked && (
        (hasUnaccepted && approver !== null && row.orderTaskStatus !== 'REMOVED')
        || (canPlan && row.orderTaskStatus === 'PLANNED' && !readiness.ready && !hasUnaccepted)
      );

      const release = readinessRelease && row.releasedAt
        ? {
          kind: readinessRelease.kind,
          reason: readinessRelease.reason,
          releasedAt: new Date(row.releasedAt).toISOString(),
          releasedBy: row.releasedById === null ? null : (releasers.get(row.releasedById) ?? null),
        }
        : null;

      const shortageViews: ShortageView[] = shortageList.map((shortage: ShortageInfo) => ({
        completionItemId: shortage.completionItemId,
        materialName: shortage.materialName,
        substitute: shortage.substitute,
        accepted: shortage.accepted,
        supplemented: shortage.supplemented,
        canSupplement: shortage.accepted && !shortage.substitute && !shortage.supplemented && canSupplementMember,
        candidateTasks: shortage.accepted ? [] : (candidates.get(shortage.completionItemId) ?? []),
      }));

      return {
        progress,
        view: {
          orderTaskId: row.orderTaskId,
          taskId: row.taskId,
          taskNumber: row.taskNumber,
          title: row.title,
          location: row.location ?? null,
          systemType: systemTypes.get(row.taskId) ?? null,
          status: row.orderTaskStatus,
          statusLabel: ORDER_TASK_STATUS_LABELS[row.orderTaskStatus],
          stage: readiness.stage,
          stageLabel: STAGE_LABELS[readiness.stage],
          ready: readiness.ready,
          noLogistics: readiness.noLogistics,
          missing: readiness.missing,
          warnings: readiness.warnings,
          canRelease,
          shortages: shortageViews,
          release,
          activitiesTotal: activity.total,
          activitiesCompleted: activity.completed,
          progressPercent: progress.percent,
          noActivities: progress.noActivities,
          syncError: row.syncError ?? null,
        },
      };
    });

    return {
      order: {
        ...order,
        contractNumber: contract?.contractNumber ?? null,
        contractName: contract?.contractName ?? null,
        statusLabel: ORDER_STATUS_LABELS[order.status],
      },
      progressPercent: computeOrderProgress(built.map(task => ({ orderTaskStatus: task.view.status, progress: task.progress }))),
      tasks: built.map(task => task.view),
    };
  }

  /** Zadania kontraktu, które można dodać do zlecenia (D-3: bez pomocniczych, wyłączonych typów i anulowanych w logistyce). */
  async availableTasks(contractId: number): Promise<AvailableTaskView[]> {
    const manager = this.dataSource.manager;
    const candidates = await manager.query(
      `SELECT t.id AS "taskId", t.task_number AS "taskNumber", t.title,
              st.task_type AS "logisticsType", st.status AS "logisticsStatus"
       FROM tasks t
       LEFT JOIN subsystem_tasks st ON st.task_number = t.task_number
       WHERE t.contract_id = $1 AND t.deleted_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM realization_order_tasks ot WHERE ot.task_id = t.id AND ot.status <> 'REMOVED'
         )
       ORDER BY t.task_number`,
      [contractId],
    ) as AvailableTaskRow[];

    const systemTypes = await this.loadSystemTypes(manager, candidates.map(task => task.taskId));
    const excluded = new Set((await manager.query(
      `SELECT system_type AS "systemType" FROM realization_type_settings WHERE excluded = TRUE`,
    ) as Array<{ systemType: string }>).map(row => row.systemType));

    const eligible = candidates.filter(task => {
      const systemType = systemTypes.get(task.taskId) ?? null;
      return !(task.logisticsType !== null && (AUXILIARY_TASK_TYPES as readonly string[]).includes(task.logisticsType))
        && task.logisticsStatus !== 'CANCELLED'
        && !(systemType !== null && excluded.has(systemType));
    });
    const eligibleIds = eligible.map(task => task.taskId);
    const logistics = await this.orderTaskService.loadLogisticsInput(manager, eligibleIds);
    const shortages = await this.orderTaskService.loadShortages(manager, eligibleIds);

    return eligible.map(task => {
      const readiness = computeReadiness({
        ...logistics.get(task.taskId)!,
        orderTaskStatus: 'PLANNED',
        release: null,
        shortages: shortages.get(task.taskId) ?? [],
      });
      return {
        taskId: task.taskId,
        taskNumber: task.taskNumber,
        title: task.title,
        systemType: systemTypes.get(task.taskId) ?? null,
        stage: readiness.stage,
        stageLabel: STAGE_LABELS[readiness.stage],
        missing: readiness.missing,
      };
    });
  }

  /** Typ systemu zadania: podsystem, a bez niego kod typu (jak OrderTaskService.resolveSystemType), w jednym zapytaniu. */
  private async loadSystemTypes(manager: EntityManager, taskIds: number[]): Promise<Map<number, string | null>> {
    const rows = await manager.query(
      `SELECT t.id AS "taskId", COALESCE(NULLIF(s.system_type, ''), tt.code) AS "systemType"
       FROM tasks t
       LEFT JOIN subsystems s ON s.id = t.subsystem_id
       LEFT JOIN task_types tt ON tt.id = t.task_type_id
       WHERE t.id = ANY($1::int[])`,
      [taskIds],
    ) as Array<{ taskId: number; systemType: string | null }>;
    return new Map<number, string | null>(rows.map(row => [row.taskId, row.systemType] as const));
  }

  private async loadActivityCounts(
    manager: EntityManager,
    taskIds: number[],
  ): Promise<Map<number, { total: number; completed: number }>> {
    const rows = await manager.query(
      `SELECT task_id AS "taskId", COUNT(*)::int AS total, (COUNT(*) FILTER (WHERE is_completed))::int AS completed
       FROM task_activities
       WHERE task_id = ANY($1::int[])
       GROUP BY task_id`,
      [taskIds],
    ) as Array<{ taskId: number; total: number; completed: number }>;
    return new Map(rows.map(row => [row.taskId, { total: row.total, completed: row.completed }] as const));
  }

  private async loadUserNames(manager: EntityManager, userIds: number[]): Promise<Map<number, string>> {
    const rows = await manager.query(
      `SELECT id, first_name AS "firstName", last_name AS "lastName" FROM users WHERE id = ANY($1::int[])`,
      [userIds],
    ) as Array<{ id: number; firstName: string; lastName: string }>;
    return new Map(rows.map(row => [row.id, `${row.firstName} ${row.lastName}`] as const));
  }

  /** Zadania podsystemu, których może dotyczyć niezaakceptowany brak (ta sama reguła co loadShortageTargets). */
  private async loadCandidates(
    manager: EntityManager,
    shortages: Map<number, ShortageInfo[]>,
    visibleTaskIds: Set<number> | null,
  ): Promise<Map<number, CandidateTaskView[]>> {
    const itemIds = [...new Set([...shortages.values()].flat()
      .filter(shortage => !shortage.accepted)
      .map(shortage => shortage.completionItemId))];
    const result = new Map<number, CandidateTaskView[]>();
    if (itemIds.length === 0) {
      return result;
    }
    const rows = await manager.query(
      `SELECT ci.id AS "completionItemId", t.id AS "taskId", t.task_number AS "taskNumber"
       FROM completion_items ci
       JOIN completion_orders co ON co.id = ci.completion_order_id
       JOIN tasks t ON t.subsystem_id = co.subsystem_id AND t.deleted_at IS NULL
       WHERE ci.id = ANY($1::int[])
       ORDER BY t.task_number`,
      [itemIds],
    ) as Array<{ completionItemId: number; taskId: number; taskNumber: string }>;
    for (const row of rows) {
      // D-6: brak nie może ujawniać numerów zadań niewidocznych dla pracownika.
      if (visibleTaskIds && !visibleTaskIds.has(row.taskId)) continue;
      const list = result.get(row.completionItemId) ?? [];
      list.push({ taskId: row.taskId, taskNumber: row.taskNumber });
      result.set(row.completionItemId, list);
    }
    return result;
  }

  private async isSupplementMember(userId: number): Promise<boolean> {
    const [managers, technical] = await Promise.all([
      activeMembers(PARTY_FUNCTION_KEYS.MANAGER),
      activeMembers(PARTY_FUNCTION_KEYS.TECHNICAL),
    ]);
    return [...managers, ...technical].some(user => user.id === userId);
  }
}

export const orderDetails = new OrderDetailService();
