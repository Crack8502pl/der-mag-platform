// src/services/realization.service.ts
// Serwis modułu realizacji: zlecenia (lista, tworzenie, odczyt, zmiana, anulowanie)

import api from './api';
import type {
  CreateOrderInput,
  OrderDetail,
  OrderFilters,
  RealizationOrder,
  RealizationOrderListItem,
} from '../types/realization.types';

const DEFAULT_ERROR_MESSAGE = 'Nie udało się wykonać operacji.';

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
   * Odczyt zlecenia po ID
   */
  async getOrder(id: number): Promise<RealizationOrder> {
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
