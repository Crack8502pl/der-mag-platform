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
