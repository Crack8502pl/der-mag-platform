import { In, type DataSource, type EntityManager } from 'typeorm';
import { AppDataSource } from '../../../config/database';
import { ActivityTemplate } from '../../../entities/ActivityTemplate';
import { TaskActivity } from '../../../entities/TaskActivity';
import { domainEventBus, type DomainEventBus } from '../../events/DomainEventBus';
import { activeMembers } from '../../function-groups/services/FunctionGroupService';
import { recordRealizationAudit } from '../audit';
import { AUXILIARY_TASK_TYPES, PARTY_FUNCTION_KEYS, type RealizationActor, type ReleaseKind } from '../contracts';
import { RealizationOrder } from '../entities/RealizationOrder';
import { RealizationOrderTask } from '../entities/RealizationOrderTask';
import { RealizationShortage } from '../entities/RealizationShortage';
import { RealizationShortageTask } from '../entities/RealizationShortageTask';
import { RealizationError } from '../errors';
import { computeReadiness, type ReadinessInput } from '../logic/readiness';
import { parseIdList, parseReason } from '../logic/validation';

export type LogisticsInput = Pick<ReadinessInput, 'subsystemTaskStatus' | 'requiresPrefabrication' | 'auxiliaryTasks'>;

export type ShortageInfo = ReadinessInput['shortages'][number] & { completionItemId: number };

interface ShortageRow extends ShortageInfo {
  taskId: number;
}

interface TaskRow {
  id: number;
  taskNumber: string | null;
  contractId: number | null;
  deleted: boolean;
  logisticsType: string | null;
  logisticsStatus: string | null;
}

interface TaskProblem {
  taskId: number;
  taskNumber: string | null;
  problem: string;
}

export type ApproverRole = 'PROJECT_MANAGER' | 'TECHNICAL' | 'ADMIN';

interface ShortageAcceptance {
  taskIds: number[];
  substitute: string | null;
}

const MAX_SUBSTITUTE_LENGTH = 500;
const INVALID_SHORTAGES = 'Nieprawidłowa lista braków.';

/** Wpisy braków z żądania, klucz completionItemId. Pusta lista zadań to problem 409, nie błąd formatu. */
function parseShortageAcceptances(value: unknown): Map<number, ShortageAcceptance> {
  const result = new Map<number, ShortageAcceptance>();
  if (value === undefined || value === null) {
    return result;
  }
  if (!Array.isArray(value)) {
    throw new RealizationError('VALIDATION_FAILED', INVALID_SHORTAGES);
  }
  for (const entry of value as unknown[]) {
    const { completionItemId, taskIds, substitute } = (entry ?? {}) as Record<string, unknown>;
    const [itemId] = parseIdList([completionItemId], INVALID_SHORTAGES);
    if (result.has(itemId) || (substitute !== undefined && substitute !== null && typeof substitute !== 'string')) {
      throw new RealizationError('VALIDATION_FAILED', INVALID_SHORTAGES);
    }
    const trimmed = typeof substitute === 'string' ? substitute.trim() : '';
    if (trimmed.length > MAX_SUBSTITUTE_LENGTH) {
      throw new RealizationError('VALIDATION_FAILED', 'Zamiennik może mieć najwyżej 500 znaków.');
    }
    const empty = taskIds === undefined || taskIds === null || (Array.isArray(taskIds) && taskIds.length === 0);
    result.set(itemId, {
      taskIds: empty ? [] : parseIdList(taskIds, INVALID_SHORTAGES),
      substitute: trimmed || null,
    });
  }
  return result;
}

const UNIQUE_TASK_INDEX = 'uq_realization_order_tasks_task';

function isDuplicateOrderTask(error: unknown): boolean {
  const { driverError } = (error ?? {}) as { driverError?: { code?: string; constraint?: string } };
  return driverError?.code === '23505' && driverError.constraint === UNIQUE_TASK_INDEX;
}

export class OrderTaskService {
  constructor(
    private readonly dataSource: DataSource = AppDataSource,
    private readonly bus: DomainEventBus = domainEventBus,
  ) {}

  async addTasks(orderId: number, taskIds: unknown, actor: RealizationActor): Promise<RealizationOrderTask[]> {
    const ids = parseIdList(taskIds, 'Wskaż od 1 do 200 różnych zadań.');

    try {
      return await this.bus.afterCommit(this.dataSource, async (manager, emit) => {
        const order = await this.lockOrder(manager, orderId);
        if (order.status !== 'PLANNED' && order.status !== 'IN_PROGRESS') {
          throw new RealizationError('CONFLICT', 'Zlecenia zakończonego lub anulowanego nie można zmieniać.');
        }

        await manager.query(`SELECT id FROM tasks WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE`, [ids]);
        const taskNumbers = await this.assertTasksCanBeAdded(manager, order, ids);

        const repository = manager.getRepository(RealizationOrderTask);
        const added: RealizationOrderTask[] = [];
        let activitiesAdded = 0;
        for (const taskId of ids) {
          added.push(await repository.save(repository.create({
            orderId: order.id,
            taskId,
            status: 'PLANNED',
            addedById: actor.id,
          })));
          activitiesAdded += await this.backfillActivities(manager, taskId);
        }

        await recordRealizationAudit(manager, 'REALIZATION_TASKS_ADDED', actor.id, 'realization_order', {
          orderId: order.id,
          taskIds: ids,
          taskNumbers,
          activitiesAdded,
        });
        emit({
          type: 'REALIZATION_TASKS_ADDED',
          actorId: actor.id,
          subject: { type: 'REALIZATION_ORDER', id: order.id },
          payload: { orderId: order.id, taskIds: ids },
        });
        return added;
      });
    } catch (error) {
      if (isDuplicateOrderTask(error)) {
        throw new RealizationError('CONFLICT', 'Zadanie jest już w zleceniu');
      }
      throw error;
    }
  }

  async removeTask(orderTaskId: number, reason: unknown, actor: RealizationActor): Promise<RealizationOrderTask> {
    const removedReason = parseReason(reason, 'Podaj powód usunięcia zadania (co najmniej 10 znaków).');

    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      const orderTask = await this.lockOrderTask(manager, orderTaskId);
      if (orderTask.status !== 'PLANNED') {
        throw new RealizationError('CONFLICT', 'Nie można usunąć zadania z rozpoczętymi pracami.');
      }

      orderTask.status = 'REMOVED';
      orderTask.removedAt = new Date();
      orderTask.removedReason = removedReason;
      const saved = await manager.getRepository(RealizationOrderTask).save(orderTask);

      const details = { orderId: saved.orderId, orderTaskId: saved.id, taskId: saved.taskId };
      await recordRealizationAudit(manager, 'REALIZATION_TASK_REMOVED', actor.id, 'realization_order_task', {
        ...details,
        reason: removedReason,
      });
      emit({
        type: 'REALIZATION_TASK_REMOVED',
        actorId: actor.id,
        subject: { type: 'REALIZATION_ORDER_TASK', id: saved.id },
        payload: details,
      });
      return saved;
    });
  }

  async syncActivities(orderTaskId: number, actor: RealizationActor): Promise<{ added: number }> {
    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      const orderTask = await this.lockOrderTask(manager, orderTaskId);
      if (orderTask.status === 'REMOVED' || orderTask.status === 'ACCEPTED' || orderTask.status === 'SUBMITTED') {
        throw new RealizationError(
          'CONFLICT',
          'Nie można uzupełnić czynności zadania usuniętego, odebranego lub zgłoszonego do odbioru.',
        );
      }

      const added = await this.backfillActivities(manager, orderTask.taskId);
      const details = { orderId: orderTask.orderId, orderTaskId: orderTask.id, added };
      await recordRealizationAudit(manager, 'REALIZATION_ACTIVITIES_SYNCED', actor.id, 'realization_order_task', details);
      emit({
        type: 'REALIZATION_ACTIVITIES_SYNCED',
        actorId: actor.id,
        subject: { type: 'REALIZATION_ORDER_TASK', id: orderTask.id },
        payload: details,
      });
      return { added };
    });
  }

  /** Akceptacja braków z magazynu i startu niegotowych zadań. */
  async release(
    orderTaskIds: unknown,
    reason: unknown,
    shortages: unknown,
    actor: RealizationActor,
  ): Promise<RealizationOrderTask[]> {
    const ids = parseIdList(orderTaskIds, 'Wskaż od 1 do 200 różnych zadań zlecenia.').sort((a, b) => a - b);
    const releaseReason = parseReason(reason, 'Podaj powód akceptacji (co najmniej 10 znaków).');
    const acceptances = parseShortageAcceptances(shortages);
    const canPlan = actor.permissions.all === true || actor.permissions.realization?.plan === true;

    return this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      const repository = manager.getRepository(RealizationOrderTask);
      const found = await repository.find({ where: { id: In(ids) } });
      if (found.length !== ids.length) {
        throw new RealizationError('NOT_FOUND', 'Zadanie zlecenia nie istnieje.');
      }
      const orderIds = [...new Set(found.map(orderTask => orderTask.orderId))].sort((a, b) => a - b);
      const contractIds = new Map<number, number>();
      for (const orderId of orderIds) {
        contractIds.set(orderId, (await this.lockOrder(manager, orderId)).contractId);
      }
      await manager.query(`SELECT id FROM realization_order_tasks WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE`, [ids]);

      const taskIds = found.map(orderTask => orderTask.taskId);
      const seen = await this.loadShortages(manager, taskIds);
      const acceptedItemIds = [...acceptances.keys()];
      const locked = await manager.query(
        `SELECT id FROM completion_items WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE`,
        [[...new Set([...acceptedItemIds, ...[...seen.values()].flat().map(shortage => shortage.completionItemId)])]],
      ) as Array<{ id: number }>;
      const lockedIds = new Set(locked.map(row => row.id));
      if (acceptedItemIds.some(itemId => !lockedIds.has(itemId))) {
        throw new RealizationError('NOT_FOUND', 'Pozycja kompletacji nie istnieje.');
      }

      const states = [];
      for (const id of ids) {
        const { orderTask, taskNumber, input } = await this.loadReadinessInput(manager, id);
        // loadReadinessInput przekazuje braki z loadShortages, więc mają completionItemId
        const unaccepted = (input.shortages as ShortageInfo[]).filter(shortage => !shortage.accepted);
        states.push({ orderTask, taskNumber, input, unaccepted });
      }

      const approvedAs = new Map<number, ApproverRole | null>();
      for (const orderId of orderIds) {
        approvedAs.set(orderId, await this.approverRole(manager, actor, contractIds.get(orderId)!));
      }
      for (const { orderTask, unaccepted } of states) {
        if (unaccepted.length > 0 ? !approvedAs.get(orderTask.orderId) : !canPlan) {
          throw new RealizationError('FORBIDDEN', 'Nie masz uprawnień do tej akceptacji.');
        }
      }

      const targets = await this.loadShortageTargets(manager, acceptances);
      const openItemIds = new Set(states.flatMap(state => state.unaccepted.map(shortage => shortage.completionItemId)));
      if (acceptedItemIds.some(itemId => !openItemIds.has(itemId))) {
        throw new RealizationError('CONFLICT', 'Wskazana pozycja nie jest niezaakceptowanym brakiem wybranych zadań.');
      }

      const problems: Array<{ orderTaskId: number; taskNumber: string; problem: string }> = [];
      for (const { orderTask, taskNumber, input, unaccepted } of states) {
        let problem: string | null = null;
        if (orderTask.status === 'REMOVED') {
          problem = 'Zadanie usunięte ze zlecenia';
        } else if (orderTask.status === 'PLANNED' && input.subsystemTaskStatus === 'CANCELLED') {
          problem = 'Zadanie anulowane w logistyce nie może być dopuszczone';
        } else if (unaccepted.length === 0 && computeReadiness(input).ready) {
          problem = 'Zadanie jest już gotowe – akceptacja niepotrzebna';
        } else if (unaccepted.some(shortage => !targets.has(shortage.completionItemId))) {
          problem = 'Wskaż zadania, których dotyczy brak';
        }
        if (problem) {
          problems.push({ orderTaskId: orderTask.id, taskNumber, problem });
        }
      }
      if (problems.length > 0) {
        throw new RealizationError('CONFLICT', 'Nie można zaakceptować wybranych zadań.', problems);
      }

      const materialNames = new Map(
        states.flatMap(state => state.unaccepted.map(shortage => [shortage.completionItemId, shortage.materialName])),
      );
      const shortageRepository = manager.getRepository(RealizationShortage);
      const shortageTaskRepository = manager.getRepository(RealizationShortageTask);
      for (const completionItemId of [...acceptedItemIds].sort((a, b) => a - b)) {
        const { substitute } = acceptances.get(completionItemId)!;
        const shortage = await shortageRepository.save(shortageRepository.create({
          completionItemId,
          materialName: materialNames.get(completionItemId)!.slice(0, 300),
          substitute,
          acceptReason: releaseReason,
          acceptedById: actor.id,
        }));
        for (const taskId of targets.get(completionItemId)!) {
          await shortageTaskRepository.save(shortageTaskRepository.create({ shortageId: shortage.id, taskId }));
        }
      }

      const remaining = await this.loadShortages(manager, taskIds);
      const releasedAt = new Date();
      const kinds = new Map<number, ReleaseKind>();
      for (const { orderTask, input } of states) {
        const logisticsReady = computeReadiness({ ...input, release: null, shortages: [] }).ready;
        const hasShortage = (remaining.get(orderTask.taskId)?.length ?? 0) > 0;
        if (orderTask.status !== 'PLANNED' || logisticsReady || !(hasShortage || canPlan)) {
          continue;
        }
        orderTask.releaseKind = input.subsystemTaskStatus === null ? 'NO_LOGISTICS' : 'OVERRIDE';
        orderTask.releaseReason = releaseReason;
        orderTask.releasedById = actor.id;
        orderTask.releasedAt = releasedAt;
        await repository.save(orderTask);
        kinds.set(orderTask.id, orderTask.releaseKind);
      }

      for (const orderId of orderIds) {
        const inOrder = states.filter(state => state.orderTask.orderId === orderId);
        const orderTaskIdsInOrder = inOrder.map(state => state.orderTask.id);
        const itemIds = new Set(inOrder.flatMap(state => state.unaccepted.map(shortage => shortage.completionItemId)));
        await recordRealizationAudit(manager, 'REALIZATION_TASKS_RELEASED', actor.id, 'realization_order', {
          orderId,
          orderTaskIds: orderTaskIdsInOrder,
          kinds: Object.fromEntries(orderTaskIdsInOrder.filter(id => kinds.has(id)).map(id => [id, kinds.get(id)])),
          reason: releaseReason,
          missingBefore: Object.fromEntries(inOrder.map(state => [state.orderTask.id, computeReadiness(state.input).missing])),
          shortages: [...itemIds].sort((a, b) => a - b).map(completionItemId => ({
            completionItemId,
            materialName: materialNames.get(completionItemId),
            taskIds: targets.get(completionItemId),
            substitute: acceptances.get(completionItemId)!.substitute,
          })),
          approvedAs: approvedAs.get(orderId),
        });
        emit({
          type: 'REALIZATION_TASKS_RELEASED',
          actorId: actor.id,
          subject: { type: 'REALIZATION_ORDER', id: orderId },
          payload: { orderId, orderTaskIds: orderTaskIdsInOrder },
        });
      }
      return states.map(state => state.orderTask);
    });
  }

  async confirmSupplement(orderTaskId: number, completionItemId: number, actor: RealizationActor): Promise<void> {
    await this.bus.afterCommit(this.dataSource, async (manager, emit) => {
      if (!(await this.isMember(PARTY_FUNCTION_KEYS.MANAGER, actor.id))
        && !(await this.isMember(PARTY_FUNCTION_KEYS.TECHNICAL, actor.id))) {
        throw new RealizationError('FORBIDDEN', 'Uzupełnienie potwierdza kierownik robót lub dział techniczny.');
      }
      const orderTask = await this.lockOrderTask(manager, orderTaskId);
      const [item] = await manager.query(`SELECT id FROM completion_items WHERE id = $1 FOR UPDATE`, [completionItemId]) as unknown[];
      if (!item) {
        throw new RealizationError('NOT_FOUND', 'Pozycja kompletacji nie istnieje.');
      }
      if (orderTask.status === 'REMOVED') {
        throw new RealizationError('CONFLICT', 'Zadanie usunięte ze zlecenia.');
      }

      const [row] = await manager.query(
        `SELECT rst.id, rst.supplemented_at AS "supplementedAt", rs.substitute, rs.material_name AS "materialName"
         FROM realization_shortages rs
         JOIN realization_shortage_tasks rst ON rst.shortage_id = rs.id
         WHERE rs.completion_item_id = $1 AND rst.task_id = $2
         FOR UPDATE OF rst`,
        [completionItemId, orderTask.taskId],
      ) as Array<{ id: number; supplementedAt: Date | null; substitute: string | null; materialName: string }>;
      if (!row) {
        throw new RealizationError('CONFLICT', 'Brak nie został zaakceptowany dla tego zadania.');
      }
      if (row.substitute) {
        throw new RealizationError('CONFLICT', 'Brak z zamiennikiem nie wymaga uzupełnienia.');
      }
      if (row.supplementedAt) {
        throw new RealizationError('CONFLICT', 'Uzupełnienie zostało już potwierdzone.');
      }

      await manager.getRepository(RealizationShortageTask).update(row.id, {
        supplementedById: actor.id,
        supplementedAt: new Date(),
      });
      const details = { orderId: orderTask.orderId, orderTaskId: orderTask.id, completionItemId, materialName: row.materialName };
      await recordRealizationAudit(manager, 'REALIZATION_SHORTAGE_SUPPLEMENTED', actor.id, 'realization_order_task', details);
      emit({
        type: 'REALIZATION_SHORTAGE_SUPPLEMENTED',
        actorId: actor.id,
        subject: { type: 'REALIZATION_ORDER_TASK', id: orderTask.id },
        payload: details,
      });
    });
  }

  async approverRole(manager: EntityManager, actor: RealizationActor, contractId: number): Promise<ApproverRole | null> {
    if (actor.permissions.all === true) {
      return 'ADMIN';
    }
    const [contract] = await manager.query(
      `SELECT project_manager_id AS "projectManagerId" FROM contracts WHERE id = $1`,
      [contractId],
    ) as Array<{ projectManagerId: number | null }>;
    if (contract?.projectManagerId === actor.id) {
      return 'PROJECT_MANAGER';
    }
    return (await this.isMember(PARTY_FUNCTION_KEYS.TECHNICAL, actor.id)) ? 'TECHNICAL' : null;
  }

  private async isMember(functionKey: string, userId: number): Promise<boolean> {
    return (await activeMembers(functionKey)).some(user => user.id === userId);
  }

  /** Zadania wskazane dla każdego braku; pomija wpisy bez zadań lub z zadaniem spoza podsystemu. */
  private async loadShortageTargets(
    manager: EntityManager,
    acceptances: Map<number, ShortageAcceptance>,
  ): Promise<Map<number, number[]>> {
    const targets = new Map<number, number[]>();
    for (const [completionItemId, { taskIds }] of acceptances) {
      const rows = await manager.query(
        `SELECT t.id, t.subsystem_id = co.subsystem_id AND t.deleted_at IS NULL AS valid
         FROM tasks t, completion_items ci JOIN completion_orders co ON co.id = ci.completion_order_id
         WHERE ci.id = $1 AND t.id = ANY($2::int[])`,
        [completionItemId, taskIds],
      ) as Array<{ id: number; valid: boolean | null }>;
      if (rows.length !== taskIds.length) {
        throw new RealizationError('NOT_FOUND', 'Zadanie nie istnieje.');
      }
      if (taskIds.length > 0 && rows.every(row => row.valid)) {
        targets.set(completionItemId, taskIds);
      }
    }
    return targets;
  }

  async resolveSystemType(manager: EntityManager, taskId: number): Promise<string | null> {
    const [subsystemRow] = await manager.query(
      `SELECT s.system_type FROM tasks t LEFT JOIN subsystems s ON s.id = t.subsystem_id WHERE t.id = $1`,
      [taskId],
    ) as Array<{ system_type: string | null }>;
    if (subsystemRow?.system_type) {
      return subsystemRow.system_type;
    }
    const [typeRow] = await manager.query(
      `SELECT tt.code FROM tasks t JOIN task_types tt ON tt.id = t.task_type_id WHERE t.id = $1`,
      [taskId],
    ) as Array<{ code: string | null }>;
    return typeRow?.code ?? null;
  }

  /** wersja zbiorcza: status SubsystemTask, prefabrykacja, zadania pomocnicze */
  async loadLogisticsInput(manager: EntityManager, taskIds: number[]): Promise<Map<number, LogisticsInput>> {
    const rows = await manager.query(
      `SELECT t.id, st.status AS "subsystemTaskStatus",
              COALESCE(rts.requires_prefabrication, FALSE) AS "requiresPrefabrication"
       FROM tasks t
       LEFT JOIN subsystem_tasks st ON st.task_number = t.task_number
       LEFT JOIN subsystems s ON s.id = t.subsystem_id
       LEFT JOIN task_types tt ON tt.id = t.task_type_id
       LEFT JOIN realization_type_settings rts ON rts.system_type = COALESCE(NULLIF(s.system_type, ''), tt.code)
       WHERE t.id = ANY($1::int[])`,
      [taskIds],
    ) as Array<{ id: number; subsystemTaskStatus: string | null; requiresPrefabrication: boolean }>;
    const result = new Map<number, LogisticsInput>(rows.map(({ id, ...input }) => [id, { ...input, auxiliaryTasks: [] }]));

    const auxiliary = await manager.query(
      `SELECT t.id, aux.task_number AS "taskNumber", aux.task_type AS "taskType", aux.status
       FROM tasks t
       JOIN subsystem_tasks aux ON aux.metadata->>'sourceTaskNumber' = t.task_number
       WHERE t.id = ANY($1::int[]) AND aux.task_type = ANY($2::text[])
       ORDER BY aux.task_number`,
      [taskIds, [...AUXILIARY_TASK_TYPES]],
    ) as Array<{ id: number; taskNumber: string; taskType: string; status: string }>;
    for (const { id, ...task } of auxiliary) {
      result.get(id)?.auxiliaryTasks.push(task);
    }
    return result;
  }

  /**
   * Braki z pozycji kompletacji, klucz taskId. Brak niezaakceptowany dotyczy wszystkich zadań podsystemu,
   * zaakceptowany – tylko zadań wskazanych przy akceptacji.
   */
  async loadShortages(manager: EntityManager, taskIds: number[]): Promise<Map<number, ShortageInfo[]>> {
    const rows = await manager.query(
      `SELECT t.id AS "taskId", ci.id AS "completionItemId",
              COALESCE(tm.material_name, bi.item_name, 'Pozycja kompletacji ' || ci.id) AS "materialName",
              rs.substitute, rs.id IS NOT NULL AS accepted, rst.supplemented_at IS NOT NULL AS supplemented
       FROM tasks t
       JOIN completion_orders co ON co.status <> 'CANCELLED'
       JOIN completion_items ci ON ci.completion_order_id = co.id
       LEFT JOIN task_materials tm ON tm.id = ci.task_material_id
       LEFT JOIN workflow_generated_bom_items bi ON bi.id = ci.bom_item_id
       LEFT JOIN realization_shortages rs ON rs.completion_item_id = ci.id
       LEFT JOIN realization_shortage_tasks rst ON rst.shortage_id = rs.id AND rst.task_id = t.id
       WHERE t.id = ANY($1::int[])
         AND (ci.status = 'MISSING'
              OR (ci.status <> 'SCANNED' AND (co.status IN ('COMPLETED', 'PARTIAL_ISSUED') OR rs.id IS NOT NULL)))
         AND ((rs.id IS NULL AND t.subsystem_id = co.subsystem_id AND t.deleted_at IS NULL)
              OR rst.id IS NOT NULL)
       ORDER BY ci.id`,
      [taskIds],
    ) as ShortageRow[];

    const result = new Map<number, ShortageInfo[]>(taskIds.map(taskId => [taskId, []]));
    for (const { taskId, ...shortage } of rows) {
      result.get(taskId)?.push(shortage);
    }
    return result;
  }

  async loadReadinessInput(
    manager: EntityManager,
    orderTaskId: number,
  ): Promise<{ orderTask: RealizationOrderTask; taskNumber: string; input: ReadinessInput }> {
    const orderTask = await manager.getRepository(RealizationOrderTask).findOne({ where: { id: orderTaskId } });
    if (!orderTask) {
      throw new RealizationError('NOT_FOUND', 'Zadanie zlecenia nie istnieje.');
    }
    const [task] = await manager.query(
      `SELECT task_number AS "taskNumber" FROM tasks WHERE id = $1`,
      [orderTask.taskId],
    ) as Array<{ taskNumber: string | null }>;
    const logistics = (await this.loadLogisticsInput(manager, [orderTask.taskId])).get(orderTask.taskId);
    if (!task || !logistics) {
      throw new RealizationError('NOT_FOUND', 'Zadanie nie istnieje.');
    }
    const shortages = (await this.loadShortages(manager, [orderTask.taskId])).get(orderTask.taskId) ?? [];
    const { releaseKind, releaseReason } = orderTask;

    return {
      orderTask,
      taskNumber: task.taskNumber ?? '',
      input: {
        ...logistics,
        orderTaskStatus: orderTask.status,
        release: releaseKind && releaseReason ? { kind: releaseKind, reason: releaseReason } : null,
        shortages,
      },
    };
  }

  /** wspólne: dodaje brakujące czynności, zwraca liczbę dodanych */
  async backfillActivities(manager: EntityManager, taskId: number): Promise<number> {
    const [task] = await manager.query(
      `SELECT task_type_id AS "taskTypeId" FROM tasks WHERE id = $1`,
      [taskId],
    ) as Array<{ taskTypeId: number | null }>;
    if (!task?.taskTypeId) {
      return 0;
    }

    const templates = await manager.getRepository(ActivityTemplate).find({
      where: { taskTypeId: task.taskTypeId, active: true },
      order: { sequence: 'ASC' },
    });
    const existing = await manager.query(
      `SELECT activity_template_id AS "templateId" FROM task_activities WHERE task_id = $1`,
      [taskId],
    ) as Array<{ templateId: number | null }>;
    const existingIds = new Set(existing.map(row => row.templateId));
    const missing = templates.filter(template => !existingIds.has(template.id));

    const repository = manager.getRepository(TaskActivity);
    for (const template of missing) {
      await repository.save(repository.create({
        taskId,
        activityTemplateId: template.id,
        name: template.name,
        description: template.description,
        sequence: template.sequence,
        requiresPhoto: template.requiresPhoto,
        isCompleted: false,
      }));
    }
    return missing.length;
  }

  /** Zbiera problemy wszystkich zadań; zwraca numery zadań w kolejności identyfikatorów. */
  private async assertTasksCanBeAdded(
    manager: EntityManager,
    order: RealizationOrder,
    taskIds: number[],
  ): Promise<Array<string | null>> {
    const rows = await manager.query(
      `SELECT t.id, t.task_number AS "taskNumber", t.contract_id AS "contractId",
              t.deleted_at IS NOT NULL AS deleted,
              st.task_type AS "logisticsType", st.status AS "logisticsStatus"
       FROM tasks t
       LEFT JOIN subsystem_tasks st ON st.task_number = t.task_number
       WHERE t.id = ANY($1::int[])`,
      [taskIds],
    ) as TaskRow[];
    const active = await manager.query(
      `SELECT ot.task_id AS "taskId", o.order_number AS "orderNumber"
       FROM realization_order_tasks ot
       JOIN realization_orders o ON o.id = ot.order_id
       WHERE ot.task_id = ANY($1::int[]) AND ot.status <> 'REMOVED'`,
      [taskIds],
    ) as Array<{ taskId: number; orderNumber: string }>;

    const problems: TaskProblem[] = [];
    const taskNumbers: Array<string | null> = [];
    for (const taskId of taskIds) {
      const task = rows.find(row => row.id === taskId);
      const taskNumber = task?.taskNumber ?? null;
      taskNumbers.push(taskNumber);
      const problem = await this.findProblem(manager, order, task, active.find(row => row.taskId === taskId)?.orderNumber);
      if (problem) {
        problems.push({ taskId, taskNumber, problem });
      }
    }

    if (problems.length > 0) {
      throw new RealizationError('CONFLICT', 'Nie można dodać zadań do zlecenia.', problems);
    }
    return taskNumbers;
  }

  private async findProblem(
    manager: EntityManager,
    order: RealizationOrder,
    task: TaskRow | undefined,
    activeOrderNumber: string | undefined,
  ): Promise<string | null> {
    if (!task || task.deleted) {
      return 'Zadanie nie istnieje';
    }
    if (task.contractId !== order.contractId) {
      return 'Zadanie należy do innego kontraktu';
    }
    if ((AUXILIARY_TASK_TYPES as readonly string[]).includes(task.logisticsType ?? '')) {
      return 'Zadanie pomocnicze logistyki nie może być w zleceniu';
    }
    if (task.logisticsStatus === 'CANCELLED') {
      return 'Zadanie anulowane w logistyce';
    }
    const systemType = await this.resolveSystemType(manager, task.id);
    const [setting] = await manager.query(
      `SELECT excluded FROM realization_type_settings WHERE system_type = $1`,
      [systemType],
    ) as Array<{ excluded: boolean }>;
    if (setting?.excluded) {
      return 'Ten typ zadań jest wyłączony z realizacji';
    }
    return activeOrderNumber ? `Zadanie jest już w zleceniu ${activeOrderNumber}` : null;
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

  /** Blokuje najpierw zlecenie, potem jego zadanie (ta sama kolejność co przy anulowaniu zlecenia). */
  private async lockOrderTask(manager: EntityManager, id: number): Promise<RealizationOrderTask> {
    const repository = manager.getRepository(RealizationOrderTask);
    const found = await repository.findOne({ where: { id } });
    if (!found) {
      throw new RealizationError('NOT_FOUND', 'Zadanie zlecenia nie istnieje.');
    }
    await this.lockOrder(manager, found.orderId);
    return repository.findOneOrFail({ where: { id }, lock: { mode: 'pessimistic_write' } });
  }
}

export const orderTasks = new OrderTaskService();
