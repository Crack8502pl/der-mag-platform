import { orderDetails } from '../services/OrderDetailService';
import { orderTasks } from '../services/OrderTaskService';
import { handle, parseId } from './handle';

export class OrderTasksController {
  static available = handle((req) =>
    orderDetails.availableTasks(parseId(req.params.contractId, 'identyfikator kontraktu')));

  static add = handle((req, actor) =>
    orderTasks.addTasks(parseId(req.params.id, 'identyfikator zlecenia'), (req.body ?? {}).taskIds, actor), 201);

  static release = handle((req, actor) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    return orderTasks.release(body.orderTaskIds, body.reason, body.shortages, actor);
  });

  static supplement = handle(async (req, actor) => {
    await orderTasks.confirmSupplement(
      parseId(req.params.id, 'identyfikator zadania zlecenia'),
      parseId(req.params.completionItemId, 'identyfikator pozycji kompletacji'),
      actor,
    );
    return null;
  });

  static remove = handle((req, actor) =>
    orderTasks.removeTask(parseId(req.params.id, 'identyfikator zadania zlecenia'), (req.body ?? {}).reason, actor));

  static syncActivities = handle((req, actor) =>
    orderTasks.syncActivities(parseId(req.params.id, 'identyfikator zadania zlecenia'), actor));
}
