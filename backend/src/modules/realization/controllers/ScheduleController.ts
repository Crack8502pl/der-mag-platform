import { BrigadeService } from '../../../services/BrigadeService';
import { parseIsoDate } from '../logic/validation';
import { scheduleService } from '../services/ScheduleService';
import { handle, parseId } from './handle';

const INVALID_RANGE = 'Podaj poprawny zakres dat.';

export class ScheduleController {
  static listForOrder = handle(async (req, actor) => {
    const orderId = parseId(req.params.id, 'identyfikator zlecenia');
    return scheduleService.listForOrder(orderId, actor);
  });

  static listForRange = handle(async (req, actor) => {
    const brigadeId = req.query.brigadeId === undefined
      ? undefined
      : parseId(req.query.brigadeId, 'identyfikator brygady');
    const from = parseIsoDate(req.query.from, INVALID_RANGE);
    const to = parseIsoDate(req.query.to, INVALID_RANGE);
    return scheduleService.listForRange({ brigadeId, from, to }, actor);
  });

  static brigades = handle(async () => {
    const { brigades } = await new BrigadeService().getBrigades({ active: true, limit: 1000 });
    return brigades.map(({ id, code, name }) => ({ id, code, name }));
  });

  static create = handle((req, actor) =>
    scheduleService.create(parseId(req.params.id, 'identyfikator zlecenia'), req.body, actor), 201);

  static update = handle((req, actor) =>
    scheduleService.update(parseId(req.params.id, 'identyfikator wpisu harmonogramu'), req.body, actor));

  static remove = handle(async (req, actor) => {
    await scheduleService.remove(parseId(req.params.id, 'identyfikator wpisu harmonogramu'), actor);
    return null;
  });
}
