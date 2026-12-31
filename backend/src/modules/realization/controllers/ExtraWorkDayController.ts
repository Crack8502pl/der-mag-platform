import { RealizationError } from '../errors';
import { isBrigadeRestricted } from '../logic/visibility';
import { extraWorkDayService } from '../services/ExtraWorkDayService';
import { handle, parseId } from './handle';

export class ExtraWorkDayController {
  static listForOrder = handle(async (req, actor) => {
    const orderId = parseId(req.params.id, 'identyfikator zlecenia');
    // D-6: jak harmonogram zlecenia (filtr brygad: R-27b).
    if (isBrigadeRestricted(actor.permissions)) {
      throw new RealizationError('NOT_FOUND', 'Zlecenie nie istnieje.');
    }
    return extraWorkDayService.listForOrder(orderId);
  });

  static add = handle((req, actor) =>
    extraWorkDayService.add(parseId(req.params.id, 'identyfikator zlecenia'), req.body, actor), 201);

  static remove = handle((req, actor) =>
    extraWorkDayService.remove(parseId(req.params.id, 'identyfikator dodatkowego dnia'), req.body, actor));

  static lateReport = handle(async (req, actor) => {
    // D-6: pracownik z ograniczeniem brygadowym nie widzi raportu.
    if (isBrigadeRestricted(actor.permissions)) return { events: [], counts: [] };
    return extraWorkDayService.lateReport({ from: req.query.from, to: req.query.to });
  });
}
