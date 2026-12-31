import { ORDER_STATUSES, type OrderStatus } from '../contracts';
import { RealizationError } from '../errors';
import { isBrigadeRestricted } from '../logic/visibility';
import { realizationOrders, type OrderInput } from '../services/RealizationOrderService';
import { orderDetails } from '../services/OrderDetailService';
import { handle, parseId } from './handle';

function parseStatusFilter(value: unknown): OrderStatus | undefined {
  if (value === undefined) return undefined;
  if (!ORDER_STATUSES.includes(value as OrderStatus)) {
    throw new RealizationError('VALIDATION_FAILED', 'Nieznany status zlecenia.');
  }
  return value as OrderStatus;
}

export class OrdersController {
  static list = handle(async (req, actor) => {
    // D-6: pracownik z ograniczeniem brygadowym nie widzi zleceń do czasu harmonogramu.
    if (isBrigadeRestricted(actor.permissions)) return [];
    const contractId = req.query.contractId === undefined
      ? undefined
      : parseId(req.query.contractId, 'identyfikator kontraktu');
    return realizationOrders.list({ contractId, status: parseStatusFilter(req.query.status) });
  });

  static create = handle((req, actor) => realizationOrders.create((req.body ?? {}) as OrderInput, actor), 201);

  static getById = handle(async (req, actor) => {
    const id = parseId(req.params.id);
    // D-6: zlecenie niewidoczne dla pracownika z ograniczeniem brygadowym.
    if (isBrigadeRestricted(actor.permissions)) {
      throw new RealizationError('NOT_FOUND', 'Zlecenie nie istnieje.');
    }
    return orderDetails.getDetail(id, actor);
  });

  static update = handle((req, actor) =>
    realizationOrders.update(parseId(req.params.id), (req.body ?? {}) as OrderInput, actor));

  static cancel = handle((req, actor) =>
    realizationOrders.cancel(parseId(req.params.id), (req.body ?? {}).reason, actor));
}
