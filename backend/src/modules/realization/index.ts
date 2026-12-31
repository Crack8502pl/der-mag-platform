/**
 * Realizacja – public API
 *
 * This barrel file re-exports everything a consumer needs.  Internal
 * implementation details (e.g. `buildCacheKey`) are deliberately NOT
 * exported here.
 *
 * Typical usage:
 *
 * ```ts
 * import {
 *   RealizationActor,
 *   OrderStatus,
 *   OrderTaskStatus,
 *   ReleaseKind,
 *   AcceptanceParty,
 *   RealizationEventType,
 *   RealizationAuditTarget,
 * } from '@/modules/realization';
 *
 * // Use types and interfaces directly
 * const status: OrderStatus = 'PLANNED';
 * ```
 */

// ─── Contracts ────────────────────────────────────────────────────────────────
export * from './contracts';

// ─── Errors ───────────────────────────────────────────────────────────────────
export { RealizationError } from './errors';
export type { RealizationErrorCode } from './errors';

// ─── Entities ─────────────────────────────────────────────────────────────────
export { RealizationScheduleEntry } from './entities/RealizationScheduleEntry';
export { RealizationShortage } from './entities/RealizationShortage';
export { RealizationShortageTask } from './entities/RealizationShortageTask';

// ─── Audit ────────────────────────────────────────────────────────────────────
export { recordRealizationAudit } from './audit';

// ─── Routes ───────────────────────────────────────────────────────────────────
export { default as realizationRoutes } from './routes/realization.routes';