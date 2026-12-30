import { RealizationError } from '../../../../src/modules/realization/errors';
import {
  REALIZATION_EVENT_TYPES,
  REALIZATION_EVENT_LABELS,
  ORDER_STATUSES,
  ORDER_TASK_STATUSES,
  ACCEPTANCE_PARTIES,
  PARTY_FUNCTION_KEYS,
  ORDER_STATUS_LABELS,
  ORDER_TASK_STATUS_LABELS
} from '../../../../src/modules/realization/contracts';

describe('Realization contracts', () => {
  test('all event types have labels', () => {
    for (const eventType of REALIZATION_EVENT_TYPES) {
      expect(REALIZATION_EVENT_LABELS[eventType]).toBeDefined();
      expect(REALIZATION_EVENT_LABELS[eventType]).not.toBe('');
    }
  });

  test('order statuses have labels', () => {
    for (const status of ORDER_STATUSES) {
      expect(ORDER_STATUS_LABELS[status]).toBeDefined();
      expect(ORDER_STATUS_LABELS[status]).not.toBe('');
    }
  });

  test('order task statuses have labels', () => {
    for (const status of ORDER_TASK_STATUSES) {
      expect(ORDER_TASK_STATUS_LABELS[status]).toBeDefined();
      expect(ORDER_TASK_STATUS_LABELS[status]).not.toBe('');
    }
  });

  test('party function keys are correct', () => {
    expect(PARTY_FUNCTION_KEYS.TECHNICAL).toBe('TECHNICAL_REVIEW');
  });

  test('RealizationError status codes', () => {
    expect(new RealizationError('NOT_READY', 'test').status).toBe(409);
    expect(new RealizationError('FORBIDDEN', 'test').status).toBe(403);
    expect(new RealizationError('VALIDATION_FAILED', 'test').status).toBe(400);
    expect(new RealizationError('NOT_FOUND', 'test').status).toBe(404);
    expect(new RealizationError('CONFLICT', 'test').status).toBe(409);
    expect(new RealizationError('FORBIDDEN', 'test', { extra: 'data' }).details).toEqual({ extra: 'data' });
  });
});