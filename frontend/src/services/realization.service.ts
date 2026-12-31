// src/services/realization.service.ts
// Serwis modułu realizacji: zlecenia (lista, tworzenie, odczyt, zmiana, anulowanie)

import api from './api';
import type {
  ActivityTemplateInput,
  ActivityTemplateView,
  AvailableTaskView,
  CoverageRow,
  CreateOrderInput,
  OrderDetail,
  OrderFilters,
  RealizationOrder,
  RealizationOrderListItem,
  ExtraDayCandidate,
  ExtraWorkDayInput,
  ExtraWorkDayView,
  LateExtraDayReport,
  ScheduleBrigadeOption,
  ScheduleEntryInput,
  ScheduleEntryView,
  TypeSettingInput,
  TypeSettingView,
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

  /**
   * Ustawienia typów systemów (przełączniki i odległość GPS)
   */
  async listTypeSettings(): Promise<TypeSettingView[]> {
    const response = await api.get('/realization/settings/types');
    return response.data.data;
  },

  /**
   * Zmiana ustawień typu systemu
   */
  async updateTypeSetting(systemType: string, input: TypeSettingInput): Promise<TypeSettingView> {
    const response = await api.put(`/realization/settings/types/${encodeURIComponent(systemType)}`, input);
    return response.data.data;
  },

  /**
   * Raport pokrycia: typy zadań z liczbą aktywnych czynności
   */
  async getCoverage(): Promise<CoverageRow[]> {
    const response = await api.get('/realization/settings/coverage');
    return response.data.data;
  },

  /**
   * Szablony czynności typu zadania (domyślnie tylko aktywne)
   */
  async listActivityTemplates(taskTypeId: number, includeInactive = false): Promise<ActivityTemplateView[]> {
    const response = await api.get('/realization/settings/activity-templates', {
      params: { taskTypeId, includeInactive: String(includeInactive) },
    });
    return response.data.data;
  },

  /**
   * Dodanie szablonu czynności do typu zadania
   */
  async createActivityTemplate(taskTypeId: number, input: ActivityTemplateInput): Promise<ActivityTemplateView> {
    const response = await api.post('/realization/settings/activity-templates', { ...input, taskTypeId });
    return response.data.data;
  },

  /**
   * Zmiana szablonu czynności
   */
  async updateActivityTemplate(id: number, input: ActivityTemplateInput): Promise<ActivityTemplateView> {
    const response = await api.put(`/realization/settings/activity-templates/${id}`, input);
    return response.data.data;
  },

  /**
   * Wyłączenie szablonu czynności (bez usuwania)
   */
  async deactivateActivityTemplate(id: number): Promise<ActivityTemplateView> {
    const response = await api.post(`/realization/settings/activity-templates/${id}/deactivate`);
    return response.data.data;
  },

  /**
   * Zmiana kolejności: ids to wszystkie aktywne szablony typu w nowej kolejności
   */
  async reorderActivityTemplates(taskTypeId: number, ids: number[]): Promise<ActivityTemplateView[]> {
    const response = await api.post('/realization/settings/activity-templates/reorder', { taskTypeId, ids });
    return response.data.data;
  },

  /**
   * Harmonogram zlecenia: wpisy wszystkich zadań, także nieaktywne (historia)
   */
  async listOrderSchedule(orderId: number): Promise<ScheduleEntryView[]> {
    const response = await api.get(`/realization/orders/${orderId}/schedule`);
    return response.data.data;
  },

  /**
   * Aktywne brygady do wyboru w harmonogramie (bez uprawnień do modułu brygad)
   */
  async listScheduleBrigades(): Promise<ScheduleBrigadeOption[]> {
    const response = await api.get('/realization/schedule/brigades');
    return response.data.data;
  },

  /**
   * Dodanie wpisu harmonogramu do zlecenia
   */
  async createScheduleEntry(orderId: number, input: ScheduleEntryInput): Promise<ScheduleEntryView> {
    const response = await api.post(`/realization/orders/${orderId}/schedule`, input);
    return response.data.data;
  },

  /**
   * Zmiana wpisu harmonogramu (zastępuje wszystkie pola wpisu)
   */
  async updateScheduleEntry(id: number, input: ScheduleEntryInput): Promise<ScheduleEntryView> {
    const response = await api.put(`/realization/schedule/${id}`, input);
    return response.data.data;
  },

  /**
   * Usunięcie wpisu harmonogramu (miękkie, z zachowaniem historii)
   */
  async removeScheduleEntry(id: number): Promise<void> {
    await api.post(`/realization/schedule/${id}/delete`);
  },

  /**
   * Dodatkowe dni pracy zlecenia, także wycofane (historia)
   */
  async listExtraDays(orderId: number): Promise<ExtraWorkDayView[]> {
    const response = await api.get(`/realization/orders/${orderId}/extra-days`);
    return response.data.data;
  },

  /**
   * Członkowie brygad, którym można dodać dzień
   */
  async listExtraDayCandidates(orderId: number): Promise<ExtraDayCandidate[]> {
    const response = await api.get(`/realization/orders/${orderId}/extra-days/candidates`);
    return response.data.data;
  },

  /**
   * Dodanie dodatkowego dnia pracy
   */
  async addExtraDay(orderId: number, input: ExtraWorkDayInput): Promise<ExtraWorkDayView> {
    const response = await api.post(`/realization/orders/${orderId}/extra-days`, input);
    return response.data.data;
  },

  /**
   * Wycofanie dodatkowego dnia (wpis zostaje w historii)
   */
  async removeExtraDay(id: number, reason?: string): Promise<ExtraWorkDayView> {
    const response = await api.post(`/realization/extra-days/${id}/remove`, { reason });
    return response.data.data;
  },

  /**
   * Raport dodań i wycofań po terminie; zakres dotyczy dnia pracy
   */
  async getLateExtraDays(from: string, to: string): Promise<LateExtraDayReport> {
    const response = await api.get('/realization/extra-days/late', { params: { from, to } });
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
