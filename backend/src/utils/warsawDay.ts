// src/utils/warsawDay.ts
// „Dziś” dla członkostwa w brygadach: data kalendarzowa w Polsce, niezależnie od strefy serwera i bazy.

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Warsaw',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Data w strefie Europe/Warsaw w formacie YYYY-MM-DD. */
export function warsawDay(at: Date = new Date()): string {
  const parts = formatter.formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Dzień poprzedzający datę YYYY-MM-DD (rachunek na kalendarzu, bez wpływu zmiany czasu). */
export function previousDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}
