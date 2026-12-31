import { activityTemplates } from '../services/ActivityTemplateService';
import { realizationSettings } from '../services/SettingsService';
import { handle, parseId } from './handle';

export class SettingsController {
  static listTypes = handle(() => realizationSettings.listTypes());

  static updateType = handle((req, actor) =>
    realizationSettings.updateType(String(req.params.systemType), req.body, actor));

  static listActivityTemplates = handle((req) =>
    activityTemplates.list(
      parseId(req.query.taskTypeId, 'identyfikator typu zadania'),
      req.query.includeInactive === 'true',
    ));

  static createActivityTemplate = handle((req, actor) =>
    activityTemplates.create(req.body ?? {}, actor), 201);

  static updateActivityTemplate = handle((req, actor) =>
    activityTemplates.update(parseId(req.params.id, 'identyfikator czynności'), req.body ?? {}, actor));

  static deactivateActivityTemplate = handle((req, actor) =>
    activityTemplates.deactivate(parseId(req.params.id, 'identyfikator czynności'), actor));

  static reorderActivityTemplates = handle((req, actor) =>
    activityTemplates.reorder(
      parseId((req.body ?? {}).taskTypeId, 'identyfikator typu zadania'),
      (req.body ?? {}).ids,
      actor,
    ));

  static coverage = handle(() => activityTemplates.coverage());
}
