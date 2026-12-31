import { recordRealizationAudit } from '../../../../src/modules/realization/audit';
import type { EntityManager } from 'typeorm';

describe('recordRealizationAudit', () => {
  it('should insert audit log with correct parameters', async () => {
    const mockManager: Pick<EntityManager, 'query'> = {
      query: jest.fn() as unknown as EntityManager['query'],
    };

    const eventType = 'REALIZATION_ORDER_CREATED';
    const actorId = 1;
    const targetType = 'realization_order';
    const details = { orderId: 123 };

    await recordRealizationAudit(mockManager, eventType, actorId, targetType, details);

    const callArgs = (mockManager.query as jest.Mock).mock.calls[0];
    expect(callArgs[0]).toBe(`INSERT INTO audit_logs (event_type, user_id, details, created_at) VALUES ($1, $2, $3::jsonb, NOW())`);
    expect(callArgs[1]).toEqual([eventType, actorId, JSON.stringify({ targetType, ...details })]);
  });

  it('should properly serialize details to JSON', async () => {
    const mockManager: Pick<EntityManager, 'query'> = {
      query: jest.fn() as unknown as EntityManager['query'],
    };

    const eventType = 'REALIZATION_TASK_STARTED';
    const actorId = null;
    const targetType = 'realization_order_task';
    const details = { taskId: 456, description: 'Test task' };

    await recordRealizationAudit(mockManager, eventType, actorId, targetType, details);

    const callArgs = (mockManager.query as jest.Mock).mock.calls[0];
    expect(callArgs[0]).toBe(`INSERT INTO audit_logs (event_type, user_id, details, created_at) VALUES ($1, $2, $3::jsonb, NOW())`);
    expect(callArgs[1]).toEqual([eventType, actorId, JSON.stringify({ targetType, ...details })]);
  });

  it('should not contain UPDATE or DELETE in SQL', async () => {
    const mockManager: Pick<EntityManager, 'query'> = {
      query: jest.fn(),
    };

    const eventType = 'REALIZATION_ORDER_CANCELLED';
    const actorId = 789;
    const targetType = 'realization_order';
    const details = { orderId: 321 };

    await recordRealizationAudit(mockManager, eventType, actorId, targetType, details);

    const callArgs = (mockManager.query as jest.Mock).mock.calls[0];
    const sql = callArgs[0] as string;

    expect(sql).not.toContain('UPDATE');
    expect(sql).not.toContain('DELETE');
  });
});