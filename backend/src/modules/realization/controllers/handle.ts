import { Request, Response } from 'express';
import { EffectivePermissionsService } from '../../function-groups/services/EffectivePermissionsService';
import { serverLogger } from '../../../utils/logger';
import type { RealizationActor } from '../contracts';
import { MAX_DB_INTEGER } from '../contracts';
import { RealizationError } from '../errors';

type Operation = (req: Request, actor: RealizationActor) => Promise<unknown>;

/** Identyfikator z adresu lub zapytania – dodatnia liczba całkowita mieszcząca się w int4, inaczej VALIDATION_FAILED. */
export function parseId(value: unknown, what = 'identyfikator'): number {
  const id = typeof value === 'string' && /^\d{1,10}$/.test(value) ? Number(value) : value;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || id > MAX_DB_INTEGER) {
    throw new RealizationError('VALIDATION_FAILED', `Nieprawidłowy ${what}.`);
  }
  return id;
}

export function handle(operation: Operation, status = 200) {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      const effective = await EffectivePermissionsService.forRequest(req);
      if (!req.userId || !effective) throw new RealizationError('FORBIDDEN', 'Brak przypisanej roli.');
      const data = await operation(req, { id: req.userId, permissions: effective.permissions });
      res.status(status).json({ success: true, data });
    } catch (error) {
      if (error instanceof RealizationError) {
        res.status(error.status).json({ success: false, code: error.code, message: error.message, details: error.details });
      } else {
        serverLogger.error('[Realizacja] Błąd:', error);
        res.status(500).json({ success: false, message: 'Nie udało się wykonać operacji realizacji.' });
      }
    }
  };
}
