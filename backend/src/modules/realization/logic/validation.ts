import { MAX_DB_INTEGER, MIN_REASON_LENGTH } from '../contracts';
import { RealizationError } from '../errors';

const MAX_ID_LIST_LENGTH = 200;
const ISO_DATE_TIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

function invalid(message: string): RealizationError {
  return new RealizationError('VALIDATION_FAILED', message);
}

export function parseIdList(value: unknown, message: string): number[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ID_LIST_LENGTH) {
    throw invalid(message);
  }
  const ids = Array.from(value, (item: unknown) => {
    const parsed = typeof item === 'string' && /^\d+$/.test(item.trim()) ? Number(item.trim()) : item;
    if (typeof parsed !== 'number' || !Number.isSafeInteger(parsed) || parsed <= 0 || parsed > MAX_DB_INTEGER) {
      throw invalid(message);
    }
    return parsed;
  });
  if (new Set(ids).size !== ids.length) {
    throw invalid(message);
  }
  return ids;
}

export function parseReason(value: unknown, message: string): string {
  const reason = typeof value === 'string' ? value.trim() : '';
  if (reason.length < MIN_REASON_LENGTH) {
    throw invalid(message);
  }
  return reason;
}

export function parseIsoDate(value: unknown, message: string): Date {
  const match = typeof value === 'string' ? ISO_DATE_TIME_PATTERN.exec(value) : null;
  if (!match) {
    throw invalid(message);
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const calendarDate = new Date(0);
  calendarDate.setUTCFullYear(year, month - 1, day);
  if (calendarDate.getUTCFullYear() !== year || calendarDate.getUTCMonth() !== month - 1 || calendarDate.getUTCDate() !== day) {
    throw invalid(message);
  }
  return new Date(match[0]);
}
