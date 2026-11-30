import { Router } from 'express';
import { TileProxyController } from '../controllers/TileProxyController';
import { authenticate } from '../middleware/auth';
import { requireAdmin } from '../middleware/permissions';
import rateLimit from 'express-rate-limit';

const router = Router();

// Publiczny endpoint - kafelki mapy (bez autentykacji dla szybkości)
const tileLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
});
router.get('/:z/:x/:y', tileLimiter, TileProxyController.getTile);

// Endpointy administracyjne
router.get('/cache/stats', authenticate, requireAdmin, TileProxyController.getCacheStats);
router.delete('/cache', authenticate, requireAdmin, TileProxyController.clearCache);

export default router;
