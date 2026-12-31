import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { realizationService } from '../../../services/realization.service';
import type { AvailableTaskView, OrderDetail, OrderTaskView } from '../../../types/realization.types';
import { OrderTasksTab } from '../OrderTasksTab';
import { ReasonDialog } from '../ReasonDialog';

const permissions = vi.hoisted(() => ({ canPlan: false }));

vi.mock('../../../hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (module: string, action: string) =>
      permissions.canPlan && module === 'realization' && action === 'plan',
  }),
}));

vi.mock('../../../services/realization.service', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../services/realization.service')>();
  return {
    ...actual,
    realizationService: {
      availableTasks: vi.fn(),
      addTasks: vi.fn(),
      removeOrderTask: vi.fn(),
      releaseTasks: vi.fn(),
      syncActivities: vi.fn(),
      confirmSupplement: vi.fn(),
    },
  };
});

const service = realizationService as unknown as {
  availableTasks: ReturnType<typeof vi.fn>;
  addTasks: ReturnType<typeof vi.fn>;
  releaseTasks: ReturnType<typeof vi.fn>;
};

const REASON = 'Akceptacja kierownika robót';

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

beforeEach(() => {
  vi.clearAllMocks();
  permissions.canPlan = false;
});

describe('OrderTasksTab – akcje zadań', () => {
  it('bez uprawnienia plan nie ma przycisków dodawania, usuwania i uzupełniania czynności', () => {
    renderTab([{ ...baseTask, noActivities: true }]);

    expect(screen.queryByRole('button', { name: 'Dodaj zadania' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Usuń ze zlecenia' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Uzupełnij czynności' })).not.toBeInTheDocument();
  });

  it('okno powodu: 9 znaków blokuje przycisk, 10 znaków go odblokowuje i wywołuje onConfirm', () => {
    const onConfirm = vi.fn();
    render(
      <ReasonDialog
        title="Test"
        confirmLabel="Potwierdź"
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    );
    const field = screen.getByLabelText('Powód');
    const confirm = screen.getByRole('button', { name: 'Potwierdź' });

    fireEvent.change(field, { target: { value: '123456789' } });
    expect(confirm).toBeDisabled();

    fireEvent.change(field, { target: { value: '1234567890' } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith('1234567890');
  });

  it('zaznaczenie 2 zadań i akceptacja wywołuje releaseTasks z oboma identyfikatorami', async () => {
    permissions.canPlan = true;
    service.releaseTasks.mockResolvedValue(undefined);
    const { onChanged } = renderTab([
      { ...baseTask, orderTaskId: 1, taskNumber: 'Z00010126', canRelease: true, noActivities: false },
      { ...baseTask, orderTaskId: 2, taskId: 11, taskNumber: 'Z00010127', canRelease: true, noActivities: false },
    ]);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Zaznacz zadanie Z00010126 do akceptacji' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Zaznacz zadanie Z00010127 do akceptacji' }));
    fireEvent.click(screen.getByRole('button', { name: 'Akceptuj (2)' }));

    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Powód'), { target: { value: REASON } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Akceptuj (2)' }));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(service.releaseTasks).toHaveBeenCalledWith([1, 2], REASON, []);
  });

  it('brak bez wskazanego zadania blokuje akceptację, wskazanie zadania ją odblokowuje', () => {
    permissions.canPlan = true;
    renderTab([
      {
        ...baseTask,
        canRelease: true,
        noActivities: false,
        shortages: [
          {
            completionItemId: 5,
            materialName: 'Kabel UTP',
            substitute: null,
            accepted: false,
            supplemented: false,
            canSupplement: false,
            candidateTasks: [{ taskId: 20, taskNumber: 'Z00020126' }],
          },
        ],
      },
    ]);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Zaznacz zadanie Z00010126 do akceptacji' }));
    fireEvent.click(screen.getByRole('button', { name: 'Akceptuj (1)' }));

    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Powód'), { target: { value: REASON } });
    const confirm = within(dialog).getByRole('button', { name: 'Akceptuj (1)' });
    expect(confirm).toBeDisabled();

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Z00020126' }));
    expect(confirm).toBeEnabled();
  });

  it('409 z details przy dodawaniu pokazuje numer zadania i problem', async () => {
    permissions.canPlan = true;
    const available: AvailableTaskView = {
      taskId: 30,
      taskNumber: 'Z00030126',
      title: 'Kamera wejściowa',
      systemType: 'CCTV',
      stage: 'COMPLETION',
      stageLabel: 'Kompletacja',
      missing: [],
    };
    service.availableTasks.mockResolvedValue([available]);
    service.addTasks.mockRejectedValue({
      response: {
        data: {
          success: false,
          code: 'CONFLICT',
          message: 'Nie można dodać zadań do zlecenia.',
          details: [{ taskId: 30, taskNumber: 'Z00030126', problem: 'Zadanie jest już w innym zleceniu' }],
        },
      },
    });
    const { onChanged } = renderTab([baseTask]);

    fireEvent.click(screen.getByRole('button', { name: 'Dodaj zadania' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: /Z00030126/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj zaznaczone (1)' }));

    expect(await within(dialog).findByText('Nie dodano:')).toBeInTheDocument();
    expect(within(dialog).getByText('Z00030126: Zadanie jest już w innym zleceniu')).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });
});
