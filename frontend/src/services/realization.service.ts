// src/services/realization.service.ts
// Serwis modułu realizacji: zlecenia (lista, tworzenie, odczyt, zmiana, anulowanie)

import api from './api';
import type {
  AvailableTaskView,
  CreateOrderInput,
  OrderDetail,
  OrderFilters,
  RealizationOrder,
  RealizationOrderListItem,
} from '../types/realization.types';

const DEFAULT_ERROR_MESSAGE = 'Nie udało się wykonać operacji.';

/** Wpis akceptacji braku wysyłany przy akceptacji zadań (kształt z backendu, OrderTaskService.release). */
export interface ShortageAcceptanceInput {
  completionItemId: number;
  taskIds: number[];
  substitute: string | null;
}

/** Problem zadania zwrócony w `details` odpowiedzi 409 (kształt z backendu). */
export interface TaskProblem {
  taskNumber: string | null;
  problem: string;
}

export const realizationService = {
  /**
   * Lista zleceń z opcjonalnym filtrem po kontrakcie i statusie
   */
  async listOrders(filters: OrderFilters = {}): Promise<RealizationOrderListItem[]> {
    const response = await api.get('/realization/orders', { params: filters });
    return response.data.data;
  },

  /**
   * Utworzenie zlecenia dla kontraktu
   */
  async createOrder(input: CreateOrderInput): Promise<RealizationOrder> {
    const response = await api.post('/realization/orders', input);
    return response.data.data;
  },

  /**
   * Odczyt zlecenia po ID (backend zwraca OrderDetail, R-17)
   */
  async getOrder(id: number): Promise<OrderDetail> {
    const response = await api.get(`/realization/orders/${id}`);
    return response.data.data;
  },

  /**
   * Szczegóły zlecenia z zadaniami (etap, gotowość, braki, postęp)
   */
  async getOrderDetail(id: number): Promise<OrderDetail> {
    const response = await api.get(`/realization/orders/${id}`);
    return response.data.data;
  },

  /**
   * Zadania kontraktu, które można dodać do zlecenia
   */
  async availableTasks(contractId: number): Promise<AvailableTaskView[]> {
    const response = await api.get(`/realization/contracts/${contractId}/available-tasks`);
    return response.data.data;
  },

  /**
   * Dodanie zadań kontraktu do zlecenia
   */
  async addTasks(orderId: number, taskIds: number[]): Promise<void> {
    await api.post(`/realization/orders/${orderId}/tasks`, { taskIds });
  },

  /**
   * Usunięcie zadania ze zlecenia z podaniem powodu
   */
  async removeOrderTask(orderTaskId: number, reason: string): Promise<void> {
    await api.post(`/realization/order-tasks/${orderTaskId}/remove`, { reason });
  },

  /**
   * Akceptacja braków i startu niegotowych zadań
   */
  async releaseTasks(
    orderTaskIds: number[],
    reason: string,
    shortages: ShortageAcceptanceInput[],
  ): Promise<void> {
    await api.post('/realization/order-tasks/release', { orderTaskIds, reason, shortages });
  },

  /**
   * Potwierdzenie uzupełnienia braku na obiekcie
   */
  async confirmSupplement(orderTaskId: number, completionItemId: number): Promise<void> {
    await api.post(`/realization/order-tasks/${orderTaskId}/shortages/${completionItemId}/supplement`);
  },

  /**
   * Uzupełnienie listy czynności zadania; zwraca liczbę dodanych czynności
   */
  async syncActivities(orderTaskId: number): Promise<{ added: number }> {
    const response = await api.post(`/realization/order-tasks/${orderTaskId}/sync-activities`);
    return response.data.data;
  },

  /**
   * Zmiana danych zlecenia
   */
  async updateOrder(id: number, input: Partial<CreateOrderInput>): Promise<RealizationOrder> {
    const response = await api.put(`/realization/orders/${id}`, input);
    return response.data.data;
  },

  /**
   * Anulowanie zlecenia z podaniem powodu
   */
  async cancelOrder(id: number, reason: string): Promise<RealizationOrder> {
    const response = await api.post(`/realization/orders/${id}/cancel`, { reason });
    return response.data.data;
  },
};

/**
 * Komunikat błędu do wyświetlenia użytkownikowi.
 * Zwraca komunikat z odpowiedzi API albo domyślny komunikat po polsku.
 */
export function apiErrorMessage(error: unknown): string {
  const data = (error as { response?: { data?: { message?: unknown } } } | null)?.response?.data;
  const message = data?.message;
  return typeof message === 'string' && message.trim() !== '' ? message : DEFAULT_ERROR_MESSAGE;
}

/**
 * Problemy zadań z `details` odpowiedzi API (np. 409 przy dodawaniu lub akceptacji).
 * Zwraca pustą listę, gdy odpowiedź nie zawiera `details`.
 */
export function apiErrorProblems(error: unknown): TaskProblem[] {
  const data = (error as { response?: { data?: { details?: unknown } } } | null)?.response?.data;
  const details = data?.details;
  if (!Array.isArray(details)) return [];
  const problems: TaskProblem[] = [];
  for (const item of details as unknown[]) {
    const entry = (item ?? {}) as { taskNumber?: unknown; problem?: unknown };
    if (typeof entry.problem === 'string') {
      problems.push({
        taskNumber: typeof entry.taskNumber === 'string' ? entry.taskNumber : null,
        problem: entry.problem,
      });
    }
  }
  return problems;
}
