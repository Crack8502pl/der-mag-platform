import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { realizationService } from '../../../services/realization.service';
import type { OrderDetail, OrderTaskView } from '../../../types/realization.types';
import { RealizationOrderPage } from '../RealizationOrderPage';

vi.mock('../../../hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (module: string, action: string) => module === 'realization' && action === 'plan',
  }),
}));

vi.mock('../../../services/realization.service', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../services/realization.service')>();
  return {
    ...actual,
    realizationService: {
      getOrderDetail: vi.fn(),
      syncActivities: vi.fn(),
    },
  };
});

const service = realizationService as unknown as {
  getOrderDetail: ReturnType<typeof vi.fn>;
  syncActivities: ReturnType<typeof vi.fn>;
};

const task: OrderTaskView = {
  orderTaskId: 1,
  taskId: 10,
  taskNumber: 'Z00010126',
  title: 'Montaż szafy',
  location: 'Hala A',
  systemType: 'CCTV',
  status: 'PLANNED',
  statusLabel: 'Zaplanowane',
  stage: 'COMPLETION',
  stageLabel: 'Kompletacja',
  ready: false,
  noLogistics: false,
  missing: [],
  warnings: [],
  canRelease: false,
  shortages: [],
  release: null,
  activitiesTotal: 0,
  activitiesCompleted: 0,
  progressPercent: 0,
  noActivities: true,
  syncError: null,
};

const detail: OrderDetail = {
  order: {
    id: 1,
    orderNumber: 'ZL-001',
    contractId: 7,
    title: 'Montaż kamer',
    description: null,
    status: 'IN_PROGRESS',
    plannedStartAt: null,
    plannedEndAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    contractNumber: 'K-2026/07',
    contractName: 'Osiedle Północ',
    statusLabel: 'W realizacji',
  },
  progressPercent: 0,
  tasks: [task],
};

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/realization/orders/1']}>
      <Routes>
        <Route path="/realization/orders/:id" element={<RealizationOrderPage />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe('RealizationOrderPage – odświeżenie po akcji', () => {
  it('po onChanged komunikat o dodanych czynnościach nadal jest widoczny', async () => {
    service.getOrderDetail.mockResolvedValue(detail);
    service.syncActivities.mockResolvedValue({ added: 3 });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Uzupełnij czynności' }));

    expect(await screen.findByText('Dodano 3 czynności')).toBeInTheDocument();
    await waitFor(() => expect(service.getOrderDetail).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Dodano 3 czynności')).toBeInTheDocument();
    expect(screen.queryByText('Wczytywanie…')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Zadania' })).toBeInTheDocument();
  });

  it('błąd odświeżenia w tle pokazuje się nad zakładką, bez zastępowania strony', async () => {
    service.getOrderDetail
      .mockResolvedValueOnce(detail)
      .mockRejectedValueOnce({ response: { data: { message: 'Brak połączenia z serwerem.' } } });
    service.syncActivities.mockResolvedValue({ added: 2 });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Uzupełnij czynności' }));

    expect(await screen.findByText('Brak połączenia z serwerem.')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Zadania' })).toBeInTheDocument();
    expect(screen.getByText('Montaż kamer')).toBeInTheDocument();
    expect(screen.getByText('Dodano 2 czynności')).toBeInTheDocument();
  });
});

describe('RealizationOrderPage – ukryte zakładki', () => {
  it('pokazuje tylko zakładki włączone flagami', async () => {
    service.getOrderDetail.mockResolvedValue(detail);
    renderPage();

    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map(tab => tab.textContent)).toEqual(['Zadania', 'Harmonogram']);
  });

  it.each(['settlement', 'acceptance', 'history', 'report'])(
    'adres ?tab=%s pokazuje zakładkę Zadania',
    async tab => {
      service.getOrderDetail.mockResolvedValue(detail);
      render(
        <MemoryRouter initialEntries={[`/realization/orders/1?tab=${tab}`]}>
          <Routes>
            <Route path="/realization/orders/:id" element={<RealizationOrderPage />} />
          </Routes>
        </MemoryRouter>,
      );

      expect(await screen.findByRole('tab', { name: 'Zadania', selected: true })).toBeInTheDocument();
      expect(screen.getByText('Uzupełnij czynności')).toBeInTheDocument();
      expect(screen.queryByText('Ta część będzie dostępna wkrótce.')).not.toBeInTheDocument();
    },
  );
});

