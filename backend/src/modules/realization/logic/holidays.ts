// Święta ustawowo wolne i bloki dni wolnych. Dni to daty YYYY-MM-DD (kalendarz w Polsce);
// rachunek w UTC, więc zmiana czasu nie ma wpływu.
import { previousDay } from '../../../utils/warsawDay';

const FIXED_HOLIDAYS = ['01-01', '01-06', '05-01', '05-03', '08-15', '11-01', '11-11', '12-24', '12-25', '12-26'];
// Przesunięcia od Wielkanocy: Wielkanoc, Poniedziałek Wielkanocny, Zielone Świątki, Boże Ciało.
const EASTER_OFFSETS = [0, 1, 49, 60];

/** Niedziela wielkanocna (algorytm dla kalendarza gregoriańskiego). */
function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

export function polishHolidays(year: number): string[] {
  const easter = easterSunday(year);
  const movable = EASTER_OFFSETS.map((offset) => {
    const date = new Date(easter);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  });
  return [...FIXED_HOLIDAYS.map((day) => `${year}-${day}`), ...movable].sort();
}

/** Dzień tygodnia: 1 = poniedziałek … 7 = niedziela (jak w `workDays`). */
export function isoWeekday(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
}

export function isHoliday(day: string): boolean {
  return polishHolidays(Number(day.slice(0, 4))).includes(day);
}

/** Sobota, niedziela albo święto. */
export function isFreeDay(day: string): boolean {
  return isoWeekday(day) >= 6 || isHoliday(day);
}

/** Pierwszy dzień ciągłego bloku dni wolnych zawierającego `day`; dla dnia roboczego sam `day`. */
export function firstDayOfFreeBlock(day: string): string {
  let first = day;
  while (isFreeDay(first) && isFreeDay(previousDay(first))) {
    first = previousDay(first);
  }
  return first;
}
