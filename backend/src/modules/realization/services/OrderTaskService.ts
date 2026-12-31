import type { DataSource, EntityManager } from 'typeorm';
import { AppDataSource } from '../../../config/database';
import { ActivityTemplate } from '../../../entities/ActivityTemplate';
import { TaskActivity } from '../../../entities/TaskActivity';
import { domainEventBus, type DomainEventBus } from '../../events/DomainEventBus';
import { recordRealizationAudit } from '../audit';
import { AUXILIARY_TASK_TYPES, type RealizationActor } from '../contracts';
import { RealizationOrder } from '../entities/RealizationOrder';
import { RealizationOrderTask } from '../entities/RealizationOrderTask';
import { RealizationError } from '../errors';
import { parseIdList, parseReason } from '../logic/validation';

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
