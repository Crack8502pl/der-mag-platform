// src/components/realization/scheduleTime.ts
// Czas harmonogramu: wyświetlanie i wprowadzanie godzin wg strefy Europe/Warsaw, niezależnie od strefy przeglądarki

export const WARSAW_TIME_ZONE = 'Europe/Warsaw';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Maksymalny czas trwania wpisu (zgodny z ScheduleService.ts: 14 dób). */
export const MAX_SCHEDULE_ENTRY_MS = 14 * DAY_MS;

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const wallClockFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: WARSAW_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const LOCAL_INPUT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** Składowe daty i godziny ścienne w strefie Europe/Warsaw. */
function wallClock(date: Date): WallClock {
  const values: Record<string, number> = {};
  for (const part of wallClockFormatter.formatToParts(date)) {
    if (part.type !== 'literal') values[part.type] = Number(part.value);
  }
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour % 24,
    minute: values.minute,
    second: values.second,
  };
}

/** Przesunięcie strefy Europe/Warsaw względem UTC (w ms) w danej chwili. */
function warsawOffsetMs(date: Date): number {
  const clock = wallClock(date);
  const asUtc = Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute, clock.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

const pad = (value: number): string => String(value).padStart(2, '0');

/**
 * Zamienia wartość pola datetime-local (czas ścienny Europe/Warsaw, „YYYY-MM-DDTHH:mm”)
 * na obiekt Date (chwila w UTC). Zwraca null dla pustej lub niepoprawnej wartości.
 */
export function warsawInputToDate(value: string): Date | null {
  const match = LOCAL_INPUT_PATTERN.exec(value);
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const firstGuess = wall - warsawOffsetMs(new Date(wall));
  return new Date(wall - warsawOffsetMs(new Date(firstGuess)));
}

/** Zamienia chwilę (ISO) na wartość pola datetime-local w czasie Europe/Warsaw. */
export function dateToWarsawInput(iso: string): string {
  const clock = wallClock(new Date(iso));
  return `${clock.year}-${pad(clock.month)}-${pad(clock.day)}T${pad(clock.hour)}:${pad(clock.minute)}`;
}

/** Klucz dnia („YYYY-MM-DD”) w strefie Europe/Warsaw, używany do grupowania wpisów. */
export function warsawDayKey(iso: string): string {
  const clock = wallClock(new Date(iso));
  return `${clock.year}-${pad(clock.month)}-${pad(clock.day)}`;
}

/** Nagłówek dnia, np. „wtorek, 5 stycznia 2027”. */
export function formatWarsawDay(iso: string): string {
  return new Date(iso).toLocaleDateString('pl-PL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: WARSAW_TIME_ZONE,
  });
}

/** Data kalendarzowa „YYYY-MM-DD” z dniem tygodnia, np. „sob., 02.01.2027”. */
export function formatPlainDay(day: string): string {
  // Południe UTC to ten sam dzień w Polsce.
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('pl-PL', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: WARSAW_TIME_ZONE,
  });
}

/** Data i godzina w strefie Europe/Warsaw, np. „05.01.2027, 08:00”. */
export function formatWarsawDateTime(iso: string): string {
  return new Date(iso).toLocaleString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: WARSAW_TIME_ZONE,
  });
}
