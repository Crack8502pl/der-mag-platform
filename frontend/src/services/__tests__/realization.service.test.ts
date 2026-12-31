// src/services/__tests__/realization.service.test.ts

import { describe, it, expect, vi, beforeEach } from 'vitest';
import api from '../api';
import { realizationService, apiErrorMessage, apiErrorProblems } from '../realization.service';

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

  it('getOrder wywołuje GET dla konkretnego ID i zwraca OrderDetail', async () => {
    const detail = {
      order: {
        id: 3,
        orderNumber: 'RZ-2026-00003',
        contractId: 5,
        title: 'Montaż kamer',
        description: null,
        status: 'PLANNED',
        plannedStartAt: null,
        plannedEndAt: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        contractNumber: 'K-2026/05',
        contractName: 'Osiedle Północ',
        statusLabel: 'Zaplanowane',
      },
      progressPercent: 0,
      tasks: [],
    };
    mockedApi.get.mockResolvedValue({ data: { data: detail } });

    const result = await realizationService.getOrder(3);

    expect(mockedApi.get).toHaveBeenCalledWith('/realization/orders/3');
    expect(result).toEqual(detail);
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

describe('realizationService – zadania zlecenia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('availableTasks wywołuje GET dla kontraktu i zwraca data.data', async () => {
    const tasks = [{ taskId: 10, taskNumber: 'Z00010126' }];
    mockedApi.get.mockResolvedValue({ data: { data: tasks } });

    const result = await realizationService.availableTasks(7);

    expect(mockedApi.get).toHaveBeenCalledWith('/realization/contracts/7/available-tasks');
    expect(result).toEqual(tasks);
  });

  it('addTasks wysyła taskIds w ciele POST', async () => {
    mockedApi.post.mockResolvedValue({ data: { data: [] } });

    await realizationService.addTasks(2, [10, 11]);

    expect(mockedApi.post).toHaveBeenCalledWith('/realization/orders/2/tasks', { taskIds: [10, 11] });
  });

  it('removeOrderTask wysyła powód usunięcia', async () => {
    mockedApi.post.mockResolvedValue({ data: { data: {} } });

    await realizationService.removeOrderTask(5, 'Zadanie dublowało inne');

    expect(mockedApi.post).toHaveBeenCalledWith('/realization/order-tasks/5/remove', {
      reason: 'Zadanie dublowało inne',
    });
  });

  it('releaseTasks wysyła identyfikatory, powód i listę braków', async () => {
    mockedApi.post.mockResolvedValue({ data: { data: [] } });
    const shortages = [{ completionItemId: 4, taskIds: [10], substitute: null }];

    await realizationService.releaseTasks([1, 2], 'Akceptacja kierownika robót', shortages);

    expect(mockedApi.post).toHaveBeenCalledWith('/realization/order-tasks/release', {
      orderTaskIds: [1, 2],
      reason: 'Akceptacja kierownika robót',
      shortages,
    });
  });

  it('confirmSupplement wysyła POST na trasę uzupełnienia braku', async () => {
    mockedApi.post.mockResolvedValue({ data: { data: null } });

    await realizationService.confirmSupplement(3, 8);

    expect(mockedApi.post).toHaveBeenCalledWith('/realization/order-tasks/3/shortages/8/supplement');
  });

  it('syncActivities zwraca liczbę dodanych czynności', async () => {
    mockedApi.post.mockResolvedValue({ data: { data: { added: 4 } } });

    const result = await realizationService.syncActivities(3);

    expect(mockedApi.post).toHaveBeenCalledWith('/realization/order-tasks/3/sync-activities');
    expect(result).toEqual({ added: 4 });
  });
});

describe('apiErrorProblems', () => {
  it('zwraca numer zadania i problem z details odpowiedzi 409', () => {
    const error = {
      response: {
        data: {
          message: 'Nie można dodać zadań do zlecenia.',
          details: [{ taskId: 10, taskNumber: 'Z00010126', problem: 'Zadanie jest już w innym zleceniu' }],
        },
      },
    };
    expect(apiErrorProblems(error)).toEqual([
      { taskNumber: 'Z00010126', problem: 'Zadanie jest już w innym zleceniu' },
    ]);
  });

  it('zwraca pustą listę, gdy brak details lub błędu sieci', () => {
    expect(apiErrorProblems(new Error('Network Error'))).toEqual([]);
    expect(apiErrorProblems({ response: { data: { message: 'x' } } })).toEqual([]);
  });
});
