// src/types/realization.types.ts
// Typy modułu realizacji (zlecenia). Etykiety zgodne z backend/src/modules/realization/contracts.ts.

export const ORDER_STATUSES = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_TASK_STATUSES = [
  'PLANNED',
  'IN_PROGRESS',
  'SUBMITTED',
  'REJECTED',
  'ACCEPTED',
  'REMOVED',
] as const;
export type OrderTaskStatus = (typeof ORDER_TASK_STATUSES)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PLANNED: 'Zaplanowane',
  IN_PROGRESS: 'W realizacji',
  COMPLETED: 'Zakończone',
  CANCELLED: 'Anulowane',
};

export const ORDER_TASK_STATUS_LABELS: Record<OrderTaskStatus, string> = {
  PLANNED: 'Zaplanowane',
  IN_PROGRESS: 'W realizacji',
  SUBMITTED: 'Zgłoszone do odbioru',
  REJECTED: 'Odrzucone – do poprawy',
  ACCEPTED: 'Odebrane',
  REMOVED: 'Usunięte ze zlecenia',
};

/** Pozycja listy zleceń (kształt zgodny z OrderListItem z backendu, R-09). */
export interface RealizationOrderListItem {
  id: number;
  orderNumber: string;
  contractId: number;
  contractNumber: string | null;
  contractName: string | null;
  title: string;
  status: OrderStatus;
  statusLabel: string;
  plannedStartAt: string | null;
  plannedEndAt: string | null;
  taskCount: number;
  progressPercent: number;
}

/** Pełne zlecenie. */
export interface RealizationOrder {
  id: number;
  orderNumber: string;
  contractId: number;
  title: string;
  description: string | null;
  status: OrderStatus;
  plannedStartAt: string | null;
  plannedEndAt: string | null;
  createdAt: string;
}

export interface CreateOrderInput {
  contractId: number;
  title: string;
  description?: string;
  plannedStartAt?: string;
  plannedEndAt?: string;
}

export interface OrderFilters {
  contractId?: number;
  status?: OrderStatus;
}

/** Etap zadania wyliczany przez backend (logic/readiness.ts). */
export type RealizationStage = 'COMPLETION' | 'PREFABRICATION' | 'READY' | 'IN_PROGRESS' | 'DONE' | 'BLOCKED';

export const STAGE_LABELS: Record<RealizationStage, string> = {
  COMPLETION: 'Kompletacja',
  PREFABRICATION: 'Prefabrykacja',
  READY: 'Gotowe',
  IN_PROGRESS: 'W realizacji',
  DONE: 'Zrealizowane',
  BLOCKED: 'Zablokowane',
};

export type ReleaseKind = 'NO_LOGISTICS' | 'OVERRIDE';

export interface CandidateTaskView {
  taskId: number;
  taskNumber: string;
}

/** Zadanie kontraktu do dodania do zlecenia (kształt AvailableTaskView z backendu, R-17). */
export interface AvailableTaskView {
  taskId: number;
  taskNumber: string;
  title: string;
  systemType: string | null;
  stage: RealizationStage;
  stageLabel: string;
  missing: string[];
}

/** Brak materiałowy pozycji kompletacji (kształt ShortageView z backendu, R-16). */
export interface ShortageView {
  completionItemId: number;
  materialName: string;
  substitute: string | null;
  accepted: boolean;
  supplemented: boolean;
  canSupplement: boolean;
  /** Zadania podsystemu, których dotyczy brak; puste po akceptacji. */
  candidateTasks: CandidateTaskView[];
}

/** Zadanie w zleceniu (kształt OrderTaskView z backendu, R-16). */
export interface OrderTaskView {
  orderTaskId: number;
  taskId: number;
  taskNumber: string;
  title: string;
  location: string | null;
  systemType: string | null;
  status: OrderTaskStatus;
  statusLabel: string;
  stage: RealizationStage;
  stageLabel: string;
  ready: boolean;
  noLogistics: boolean;
  missing: string[];
  warnings: string[];
  canRelease: boolean;
  shortages: ShortageView[];
  release: { kind: ReleaseKind; reason: string; releasedAt: string; releasedBy: string | null } | null;
  activitiesTotal: number;
  activitiesCompleted: number;
  progressPercent: number;
  noActivities: boolean;
  syncError: string | null;
}

/** Ustawienia typu systemu (kształt TypeSettingView z backendu, R-20). */
export interface TypeSettingView {
  systemType: string;
  name: string;
  requiresPrefabrication: boolean;
  linearObject: boolean;
  gpsToleranceM: number | null;
  excluded: boolean;
  updatedAt: string;
}

/** Dane zapisu ustawień typu (PUT /realization/settings/types/:systemType, R-20). */
export interface TypeSettingInput {
  requiresPrefabrication: boolean;
  linearObject: boolean;
  gpsToleranceM: number | null;
  excluded: boolean;
}

/** Szablon czynności (kształt ActivityTemplateView z backendu, R-21). */
export interface ActivityTemplateView {
  id: number;
  taskTypeId: number;
  name: string;
  description: string | null;
  sequence: number;
  requiresPhoto: boolean;
  minPhotos: number;
  isMandatory: boolean;
  active: boolean;
}

/** Dane zapisu szablonu czynności (R-21). */
export interface ActivityTemplateInput {
  name: string;
  description: string | null;
  requiresPhoto: boolean;
  minPhotos: number;
  isMandatory: boolean;
}

/** Wiersz pokrycia typów zadań (kształt CoverageRow z backendu, R-21). */
export interface CoverageRow {
  taskTypeId: number;
  code: string;
  name: string;
  activeTemplates: number;
}

/** Wpis harmonogramu (kształt ScheduleEntryView z backendu, R-27). Godziny w UTC (ISO). */
export interface ScheduleEntryView {
  id: number;
  orderId: number;
  orderNumber: string;
  orderTaskId: number | null;
  taskNumber: string | null;
  brigadeId: number;
  brigadeName: string;
  brigadeCode: string;
  startsAt: string;
  endsAt: string;
  note: string | null;
  /** Identyfikatory innych wpisów tej samej brygady, które nachodzą na ten. */
  conflicts: number[];
  /** Zlecenie anulowane albo zadanie usunięte ze zlecenia (historia, tylko odczyt). */
  inactive: boolean;
  /** Brygada nieaktywna – wpis tylko do odczytu. */
  archived: boolean;
  daysWithoutMembers: string[];
}

/** Dane zapisu wpisu harmonogramu (POST/PUT, R-27). Godziny w UTC (ISO). */
export interface ScheduleEntryInput {
  brigadeId: number;
  orderTaskId: number | null;
  startsAt: string;
  endsAt: string;
  note: string | null;
}

/** Aktywna brygada do wyboru w harmonogramie (GET /realization/schedule/brigades, R-27). */
export interface ScheduleBrigadeOption {
  id: number;
  code: string;
  name: string;
}

/** Dodatkowy dzień pracy (kształt ExtraWorkDayView z backendu, R-27d). `date` to YYYY-MM-DD. */
export interface ExtraWorkDayView {
  id: number;
  brigadeMemberId: number;
  memberName: string;
  brigadeId: number;
  brigadeName: string;
  date: string;
  orderId: number;
  reason: string | null;
  late: boolean;
  createdById: number | null;
  createdByName: string | null;
  createdAt: string;
  removedAt: string | null;
  removedById: number | null;
  removedByName: string | null;
  removalReason: string | null;
  removalLate: boolean | null;
}

/** Dane dodania dnia (POST /realization/orders/:id/extra-days). */
export interface ExtraWorkDayInput {
  brigadeMemberId: number;
  date: string;
  reason?: string;
}

/** Członek brygady do wyboru (kształt ExtraDayCandidate z backendu, R-27e). */
export interface ExtraDayCandidate {
  brigadeMemberId: number;
  firstName: string | null;
  lastName: string | null;
  brigadeId: number;
  brigadeName: string;
}

/** Zdarzenie raportu „po terminie” (kształt LateExtraDayEvent z backendu, R-27d). */
export interface LateExtraDayEvent {
  extraDayId: number;
  action: 'add' | 'remove';
  date: string;
  orderId: number;
  orderNumber: string;
  memberName: string;
  userId: number | null;
  userName: string | null;
  at: string;
  reason: string | null;
}

/** Odpowiedź GET /realization/extra-days/late. */
export interface LateExtraDayReport {
  events: LateExtraDayEvent[];
  /** Liczba dodań po terminie na osobę dodającą. */
  counts: Array<{ userId: number | null; userName: string | null; count: number }>;
}

/** Odpowiedź GET /realization/orders/:id (kształt OrderDetail z backendu, R-16). */
export interface OrderDetail {
  order: RealizationOrder & {
    contractNumber: string | null;
    contractName: string | null;
    statusLabel: string;
  };
  progressPercent: number;
  tasks: OrderTaskView[];
}
