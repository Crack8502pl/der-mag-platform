// src/components/realization/extraDayRules.ts
// Podpowiedzi formularza dodatkowych dni: dni wolne i termin, zgodnie z backend logic/holidays.ts
// i ExtraWorkDayService.ts. O przyjęciu danych rozstrzyga backend.

import { warsawDayKey } from './scheduleTime';

/** Termin: najpóźniej tyle dni kalendarzowych przed pierwszym dniem bloku wolnego. */
const NOTICE_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;
const FIXED_HOLIDAYS = ['01-01', '01-06', '05-01', '05-03', '08-15', '11-01', '11-11', '12-24', '12-25', '12-26'];
/** Przesunięcia od Wielkanocy: Wielkanoc, Poniedziałek Wielkanocny, Zielone Świątki, Boże Ciało. */
const EASTER_OFFSETS = [0, 1, 49, 60];

const toDay = (time: number): string => new Date(time).toISOString().slice(0, 10);
const addDays = (day: string, count: number): string => toDay(Date.parse(day) + count * DAY_MS);

/** Niedziela wielkanocna (algorytm dla kalendarza gregoriańskiego). */
function easterSunday(year: number): number {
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
  return Date.UTC(year, month - 1, day);
}

/** Sobota, niedziela albo święto. `day` w formacie YYYY-MM-DD. */
export function isFreeDay(day: string): boolean {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  if (weekday === 0 || weekday === 6) return true;
  if (FIXED_HOLIDAYS.includes(day.slice(5))) return true;
  const easter = easterSunday(Number(day.slice(0, 4)));
  return EASTER_OFFSETS.some(offset => toDay(easter + offset * DAY_MS) === day);
}

/** Czy dziś (czas polski) minął termin dodania lub wycofania dnia `day`. */
export function isAfterDeadline(day: string, now: Date = new Date()): boolean {
  let first = day;
  while (isFreeDay(first) && isFreeDay(addDays(first, -1))) first = addDays(first, -1);
  return warsawDayKey(now.toISOString()) > addDays(first, -NOTICE_DAYS);
}
