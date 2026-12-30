import { Router } from 'express';
import { authenticate } from '../../../middleware/auth';
import { checkPermission } from '../../../middleware/permissions';
import { OrdersController } from '../controllers/OrdersController';

const router = Router();
router.use(authenticate);
router.get('/orders', checkPermission('realization', 'read'), OrdersController.list);
router.post('/orders', checkPermission('realization', 'plan'), OrdersController.create);
router.get('/orders/:id', checkPermission('realization', 'read'), OrdersController.getById);
router.put('/orders/:id', checkPermission('realization', 'plan'), OrdersController.update);
router.post('/orders/:id/cancel', checkPermission('realization', 'plan'), OrdersController.cancel);
export default router;
