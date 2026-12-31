import { realizationSettings } from '../services/SettingsService';
import { handle } from './handle';

export class SettingsController {
  static listTypes = handle(() => realizationSettings.listTypes());

  static updateType = handle((req, actor) =>
    realizationSettings.updateType(String(req.params.systemType), req.body, actor));
}
