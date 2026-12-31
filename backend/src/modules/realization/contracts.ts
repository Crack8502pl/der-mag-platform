import type { RolePermissions } from '../../entities/Role';

export interface RealizationActor { id: number; permissions: RolePermissions; }

export const ORDER_STATUSES = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
export type OrderStatus = typeof ORDER_STATUSES[number];

export const ORDER_TASK_STATUSES = ['PLANNED', 'IN_PROGRESS', 'SUBMITTED', 'REJECTED', 'ACCEPTED', 'REMOVED'] as const;
export type OrderTaskStatus = typeof ORDER_TASK_STATUSES[number];

export const RELEASE_KINDS = ['NO_LOGISTICS', 'OVERRIDE'] as const;
export type ReleaseKind = typeof RELEASE_KINDS[number];

export const AUXILIARY_TASK_TYPES = ['KOMPLETACJA_WYSYLKI', 'KOMPLETACJA_SZAF'] as const;

export const ACCEPTANCE_PARTIES = ['QA', 'TECHNICAL', 'MANAGER'] as const;
export type AcceptanceParty = typeof ACCEPTANCE_PARTIES[number];

export const PARTY_FUNCTION_KEYS: Record<AcceptanceParty, string> = {
  QA: 'REALIZATION_QA',
  TECHNICAL: 'TECHNICAL_REVIEW',
  MANAGER: 'SITE_MANAGERS'
};

export const PARTY_LABELS: Record<AcceptanceParty, string> = {
  QA: 'Kontrola jakości (QA)',
  TECHNICAL: 'Dział techniczny',
  MANAGER: 'Kierownik robót / projektu'
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PLANNED: 'Zaplanowane',
  IN_PROGRESS: 'W realizacji',
  COMPLETED: 'Zakończone',
  CANCELLED: 'Anulowane'
};

export const ORDER_TASK_STATUS_LABELS: Record<OrderTaskStatus, string> = {
  PLANNED: 'Zaplanowane',
  IN_PROGRESS: 'W realizacji',
  SUBMITTED: 'Zgłoszone do odbioru',
  REJECTED: 'Odrzucone – do poprawy',
  ACCEPTED: 'Odebrane',
  REMOVED: 'Usunięte ze zlecenia'
};

export const REALIZATION_EVENT_TYPES = [
  'REALIZATION_ORDER_CREATED', 'REALIZATION_ORDER_UPDATED', 'REALIZATION_ORDER_CANCELLED', 'REALIZATION_ORDER_COMPLETED',
  'REALIZATION_TASKS_ADDED', 'REALIZATION_TASK_REMOVED', 'REALIZATION_TASKS_RELEASED', 'REALIZATION_ACTIVITIES_SYNCED',
  'REALIZATION_TASK_STARTED', 'REALIZATION_ACTIVITY_COMPLETED', 'REALIZATION_PHOTO_ADDED', 'REALIZATION_PHOTO_REVIEWED',
  'REALIZATION_TIME_ENTRY_ADDED', 'REALIZATION_TIME_ENTRY_CORRECTED', 'REALIZATION_TIME_ENTRY_COMMENTED',
  'REALIZATION_MATERIAL_UPDATED', 'REALIZATION_SCHEDULE_CHANGED', 'REALIZATION_SETTINGS_CHANGED',
  'REALIZATION_SUBMITTED', 'REALIZATION_DECISION_RECORDED', 'REALIZATION_ACCEPTED', 'REALIZATION_REJECTED',
  'REALIZATION_EFFECTS_APPLIED', 'REALIZATION_EFFECTS_FAILED', 'REALIZATION_PROTOCOL_GENERATED', 'REALIZATION_PROTOCOL_FAILED',
  'REALIZATION_SHORTAGE_SUPPLEMENTED', 'REALIZATION_EXTRA_DAY_CHANGED',
] as const;

export type RealizationEventType = typeof REALIZATION_EVENT_TYPES[number];

/** Najwyższa wartość identyfikatora w kolumnie PostgreSQL typu int4. */
export const MAX_DB_INTEGER = 2147483647;

export const REALIZATION_EVENT_LABELS: Record<RealizationEventType, string> = {
  REALIZATION_ORDER_CREATED: 'Utworzono zlecenie',
  REALIZATION_ORDER_UPDATED: 'Zmieniono zlecenie',
  REALIZATION_ORDER_CANCELLED: 'Anulowano zlecenie',
  REALIZATION_ORDER_COMPLETED: 'Zakończono zlecenie',
  REALIZATION_TASKS_ADDED: 'Dodano zadania',
  REALIZATION_TASK_REMOVED: 'Usunięto zadanie',
  REALIZATION_TASKS_RELEASED: 'Potwierdzono gotowość',
  REALIZATION_ACTIVITIES_SYNCED: 'Uzupełniono czynności',
  REALIZATION_TASK_STARTED: 'Rozpoczęto prace',
  REALIZATION_ACTIVITY_COMPLETED: 'Wykonano czynność',
  REALIZATION_PHOTO_ADDED: 'Dodano zdjęcie',
  REALIZATION_PHOTO_REVIEWED: 'Oceniono zdjęcie',
  REALIZATION_TIME_ENTRY_ADDED: 'Dodano godziny',
  REALIZATION_TIME_ENTRY_CORRECTED: 'Skorygowano godziny',
  REALIZATION_TIME_ENTRY_COMMENTED: 'Skomentowano korektę',
  REALIZATION_MATERIAL_UPDATED: 'Zmieniono zużycie materiału',
  REALIZATION_SCHEDULE_CHANGED: 'Zmieniono harmonogram',
  REALIZATION_SETTINGS_CHANGED: 'Zmieniono ustawienia',
  REALIZATION_SUBMITTED: 'Zgłoszono do odbioru',
  REALIZATION_DECISION_RECORDED: 'Zapisano decyzję odbioru',
  REALIZATION_ACCEPTED: 'Odebrano zadanie',
  REALIZATION_REJECTED: 'Odrzucono odbiór',
  REALIZATION_EFFECTS_APPLIED: 'Zaktualizowano statusy logistyki',
  REALIZATION_EFFECTS_FAILED: 'Błąd aktualizacji statusów',
  REALIZATION_PROTOCOL_GENERATED: 'Wygenerowano protokół',
  REALIZATION_PROTOCOL_FAILED: 'Błąd generowania protokołu',
  REALIZATION_SHORTAGE_SUPPLEMENTED: 'Potwierdzono uzupełnienie braku',
  REALIZATION_EXTRA_DAY_CHANGED: 'Zmieniono dodatkowy dzień pracy'
};

export type RealizationAuditTarget = 'realization_order' | 'realization_order_task' | 'realization_settings' | 'realization_schedule' | 'realization_time_entry' | 'realization_photo' | 'realization_acceptance';

export const MIN_REASON_LENGTH = 10;