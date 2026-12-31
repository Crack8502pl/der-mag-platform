// src/services/brigadeAudit.ts
// Dziennik audytowy członkostwa w brygadach: kto, kiedy, przed/po (tylko INSERT do audit_logs).

import type { EntityManager } from 'typeorm';

export type BrigadeAuditEvent =
  | 'BRIGADE_MEMBER_ADDED'
  | 'BRIGADE_MEMBER_UPDATED'
  | 'BRIGADE_MEMBER_ENDED';

export interface BrigadeMemberSnapshot {
  validFrom: string;
  validTo: string | null;
  active: boolean;
  workDays: number[];
  brigadeId: number;
  userId: number;
}

/** Zapisuje zmienione pola w transakcji wywołującego. Bez zmian nie tworzy wpisu. */
export async function recordBrigadeMemberAudit(
  manager: Pick<EntityManager, 'query'>,
  eventType: BrigadeAuditEvent,
  actorId: number,
  targetId: number,
  previous: BrigadeMemberSnapshot | null,
  next: BrigadeMemberSnapshot,
): Promise<void> {
  const changes = (Object.keys(next) as (keyof BrigadeMemberSnapshot)[])
    .map((field) => ({ field, previousValue: previous ? previous[field] : null, newValue: next[field] }))
    .filter((change) => !previous || JSON.stringify(change.previousValue) !== JSON.stringify(change.newValue));
  if (!changes.length) return;

  await manager.query(
    `INSERT INTO audit_logs (event_type, user_id, details, created_at)
     VALUES ($1, $2, $3::jsonb, NOW())`,
    [eventType, actorId, JSON.stringify({
      targetType: 'brigade_member',
      targetId,
      brigadeId: next.brigadeId,
      memberUserId: next.userId,
      changes,
    })],
  );
}
