// src/services/__tests__/realization.service.test.ts

import { describe, it, expect, vi, beforeEach } from 'vitest';
import api from '../api';
import { realizationService, apiErrorMessage } from '../realization.service';

vi.mock('../api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
}));

const mockedApi = api as unknown as {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  put: ReturnType<typeof vi.fn>;
};

describe('realizationService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('listOrders wywołuje GET z filtrami i zwraca data.data', async () => {
    const items = [{ id: 1, orderNumber: 'RZ-2026-00001' }];
    mockedApi.get.mockResolvedValue({ data: { data: items } });

    const result = await realizationService.listOrders({ contractId: 5 });

    expect(mockedApi.get).toHaveBeenCalledWith('/realization/orders', { params: { contractId: 5 } });
    expect(result).toEqual(items);
  });

  it('createOrder wywołuje POST i zwraca data.data', async () => {
    const order = { id: 2, orderNumber: 'RZ-2026-00002' };
    const input = { contractId: 5, title: 'Montaż kamer' };
    mockedApi.post.mockResolvedValue({ data: { data: order } });

    const result = await realizationService.createOrder(input);

    expect(mockedApi.post).toHaveBeenCalledWith('/realization/orders', input);
    expect(result).toEqual(order);
  });

  it('getOrder wywołuje GET dla konkretnego ID', async () => {
    mockedApi.get.mockResolvedValue({ data: { data: { id: 3 } } });

    const result = await realizationService.getOrder(3);

    expect(mockedApi.get).toHaveBeenCalledWith('/realization/orders/3');
    expect(result).toEqual({ id: 3 });
  });

  it('updateOrder wywołuje PUT z danymi', async () => {
    mockedApi.put.mockResolvedValue({ data: { data: { id: 4, title: 'Nowy' } } });

    const result = await realizationService.updateOrder(4, { title: 'Nowy' });

    expect(mockedApi.put).toHaveBeenCalledWith('/realization/orders/4', { title: 'Nowy' });
    expect(result).toEqual({ id: 4, title: 'Nowy' });
  });

  it('cancelOrder wysyła powód w ciele żądania', async () => {
    mockedApi.post.mockResolvedValue({ data: { data: { id: 6, status: 'CANCELLED' } } });

    const result = await realizationService.cancelOrder(6, 'Zmiana zakresu umowy');

    expect(mockedApi.post).toHaveBeenCalledWith('/realization/orders/6/cancel', {
      reason: 'Zmiana zakresu umowy',
    });
    expect(result).toEqual({ id: 6, status: 'CANCELLED' });
  });
});

describe('apiErrorMessage', () => {
  it('zwraca komunikat z odpowiedzi API', () => {
    const error = { response: { data: { message: 'Kontrakt nie istnieje.' } } };
    expect(apiErrorMessage(error)).toBe('Kontrakt nie istnieje.');
  });

  it('zwraca domyślny komunikat po polsku, gdy brak komunikatu w odpowiedzi', () => {
    expect(apiErrorMessage(new Error('Network Error'))).toBe('Nie udało się wykonać operacji.');
    expect(apiErrorMessage(null)).toBe('Nie udało się wykonać operacji.');
    expect(apiErrorMessage({ response: { data: { message: '   ' } } })).toBe(
      'Nie udało się wykonać operacji.',
    );
  });
});
