import type { EntityManager } from 'typeorm';
import type { RealizationAuditTarget, RealizationEventType } from './contracts';

export async function recordRealizationAudit(
  manager: Pick<EntityManager, 'query'>,
  eventType: RealizationEventType,
  actorId: number | null,
  targetType: RealizationAuditTarget,
  details: Record<string, unknown>,
): Promise<void> {
  await manager.query(
    `INSERT INTO audit_logs (event_type, user_id, details, created_at) VALUES ($1, $2, $3::jsonb, NOW())`,
    [eventType, actorId, JSON.stringify({ targetType, ...details })],
  );
}