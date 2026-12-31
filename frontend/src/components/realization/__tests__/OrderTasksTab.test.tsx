import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { OrderDetail, OrderTaskView } from '../../../types/realization.types';
import { OrderTasksTab } from '../OrderTasksTab';

const baseTask: OrderTaskView = {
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

const detailWith = (tasks: OrderTaskView[]): OrderDetail => ({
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
  tasks,
});

const renderTab = (tasks: OrderTaskView[]) => {
  const onChanged = vi.fn();
  render(<OrderTasksTab detail={detailWith(tasks)} onChanged={onChanged} />);
  return { onChanged };
};

describe('OrderTasksTab', () => {
  it('zadanie zablokowane bez logistyki pokazuje etap, etykietę i tekst braku', () => {
    renderTab([
      {
        ...baseTask,
        stage: 'BLOCKED',
        stageLabel: 'Zablokowane',
        noLogistics: true,
        missing: ['Brak zadania logistycznego'],
      },
    ]);

    const card = screen.getByRole('article', { name: 'Zadanie Z00010126' });
    expect(within(card).getByText('Zablokowane')).toBeInTheDocument();
    expect(within(card).getByText('bez logistyki')).toBeInTheDocument();
    expect(within(card).getByText('Brak zadania logistycznego')).toBeInTheDocument();
  });

  it('ostrzeżenie o kompletacji szafy wyświetla się z klasą realization-warning', () => {
    renderTab([
      {
        ...baseTask,
        warnings: ['Kompletacja szafy jeszcze nie zakończona'],
      },
    ]);

    const warning = screen.getByText('Kompletacja szafy jeszcze nie zakończona');
    expect(warning).toHaveClass('realization-warning');
  });

  it('brak listy czynności pokazuje komunikat', () => {
    renderTab([{ ...baseTask, noActivities: true, progressPercent: 0 }]);

    expect(screen.getByText('Brak listy czynności')).toBeInTheDocument();
  });

  it('postęp 50% wyświetla się jako „50%”', () => {
    renderTab([
      {
        ...baseTask,
        activitiesTotal: 2,
        activitiesCompleted: 1,
        progressPercent: 50,
        noActivities: false,
      },
    ]);

    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.queryByText('Brak listy czynności')).not.toBeInTheDocument();
  });

  it('błąd synchronizacji logistyki pokazuje komunikat z treścią błędu', () => {
    renderTab([{ ...baseTask, syncError: 'timeout' }]);

    expect(screen.getByRole('alert')).toHaveTextContent('Błąd aktualizacji statusów logistyki: timeout');
  });

  it('braki materiałowe pokazują status pozycji etykietą po polsku', () => {
    renderTab([
      {
        ...baseTask,
        shortages: [
          {
            completionItemId: 5,
            materialName: 'Kabel UTP',
            substitute: 'Kabel UTP Cat6',
            accepted: true,
            supplemented: false,
            canSupplement: false,
            candidateTasks: [],
          },
        ],
      },
    ]);

    expect(screen.getByText('Kabel UTP – zamiennik: Kabel UTP Cat6')).toBeInTheDocument();
  });

  it('bez zadań pokazuje komunikat zamiast pustej listy', () => {
    renderTab([]);

    expect(screen.getByText('Brak zadań w zleceniu.')).toBeInTheDocument();
  });
});
