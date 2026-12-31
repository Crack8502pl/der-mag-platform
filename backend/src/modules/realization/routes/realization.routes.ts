import { Router } from 'express';
import { authenticate } from '../../../middleware/auth';
import { checkPermission } from '../../../middleware/permissions';
import { OrdersController } from '../controllers/OrdersController';
import { OrderTasksController } from '../controllers/OrderTasksController';
import { SettingsController } from '../controllers/SettingsController';

const router = Router();
router.use(authenticate);
router.get('/orders', checkPermission('realization', 'read'), OrdersController.list);
router.post('/orders', checkPermission('realization', 'plan'), OrdersController.create);
router.get('/orders/:id', checkPermission('realization', 'read'), OrdersController.getById);
router.put('/orders/:id', checkPermission('realization', 'plan'), OrdersController.update);
router.post('/orders/:id/cancel', checkPermission('realization', 'plan'), OrdersController.cancel);
router.get('/contracts/:contractId/available-tasks', checkPermission('realization', 'plan'), OrderTasksController.available);
router.post('/orders/:id/tasks', checkPermission('realization', 'plan'), OrderTasksController.add);
// release i supplement bez checkPermission: dział techniczny nie ma 'plan'; prawo sprawdza serwis (R-15).
router.post('/order-tasks/release', OrderTasksController.release);
router.post('/order-tasks/:id/shortages/:completionItemId/supplement', OrderTasksController.supplement);
router.post('/order-tasks/:id/remove', checkPermission('realization', 'plan'), OrderTasksController.remove);
router.post('/order-tasks/:id/sync-activities', checkPermission('realization', 'plan'), OrderTasksController.syncActivities);
router.get('/settings/types', checkPermission('realization', 'read'), SettingsController.listTypes);
router.put('/settings/types/:systemType', checkPermission('realization', 'settings'), SettingsController.updateType);
export default router;
