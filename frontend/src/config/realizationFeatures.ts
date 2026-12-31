/**
 * Widoczność pozycji modułu Realizacja przed pierwszym wydaniem.
 * Pozycja z wartością `false` jest ukryta w interfejsie (kod i trasy pozostają).
 * Aby włączyć pozycję, zmień jej wartość na `true` w tym jednym miejscu.
 */
export const REALIZATION_FEATURES = {
  /** Zakładki zlecenia (RealizationOrderPage) */
  orderTabs: {
    tasks: true,
    schedule: true,
    settlement: false,
    acceptance: false,
    history: false,
    report: false,
  },
  /** Linki skrótów na stronie Realizacja (RealizationPage) */
  shortcuts: {
    field: false,
    acceptance: false,
  },
} as const;

export type RealizationOrderTabFlag = keyof typeof REALIZATION_FEATURES.orderTabs;
export type RealizationShortcutFlag = keyof typeof REALIZATION_FEATURES.shortcuts;

export const isOrderTabVisible = (key: RealizationOrderTabFlag): boolean =>
  REALIZATION_FEATURES.orderTabs[key];

export const isShortcutVisible = (key: RealizationShortcutFlag): boolean =>
  REALIZATION_FEATURES.shortcuts[key];
