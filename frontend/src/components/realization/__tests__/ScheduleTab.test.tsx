import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { realizationService } from '../../../services/realization.service';
import type { ScheduleEntryView } from '../../../types/realization.types';
import { ScheduleTab } from '../ScheduleTab';

const permissions = vi.hoisted(() => ({ plan: true }));

vi.mock('../../../hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (module: string, action: string) =>
      module === 'realization' && action === 'plan' && permissions.plan,
  }),
}));

vi.mock('../../../services/realization.service', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../services/realization.service')>();
  return {
    ...actual,
    realizationService: {
      listOrderSchedule: vi.fn(),
      listScheduleBrigades: vi.fn(),
      createScheduleEntry: vi.fn(),
      updateScheduleEntry: vi.fn(),
      removeScheduleEntry: vi.fn(),
      listExtraDays: vi.fn().mockResolvedValue([]),
    },
  };
});

const service = realizationService as unknown as {
  listOrderSchedule: ReturnType<typeof vi.fn>;
  listScheduleBrigades: ReturnType<typeof vi.fn>;
  createScheduleEntry: ReturnType<typeof vi.fn>;
  updateScheduleEntry: ReturnType<typeof vi.fn>;
  removeScheduleEntry: ReturnType<typeof vi.fn>;
};

const entry = (overrides: Partial<ScheduleEntryView> = {}): ScheduleEntryView => ({
  id: 1,
  orderId: 1,
  orderNumber: 'ZL-001',
  orderTaskId: null,
  taskNumber: null,
  brigadeId: 5,
  brigadeName: 'Ekipa Alfa',
  brigadeCode: 'EA',
  // 5 stycznia 2027, 07:00–15:00 czasu polskiego (UTC+1)
  startsAt: '2027-01-05T06:00:00.000Z',
  endsAt: '2027-01-05T14:00:00.000Z',
  note: null,
  conflicts: [],
  inactive: false,
  archived: false,
  daysWithoutMembers: [],
  ...overrides,
});

const brigades = [{ id: 5, code: 'EA', name: 'Ekipa Alfa' }];

const renderTab = async (entries: ScheduleEntryView[], orderStatus: 'PLANNED' | 'IN_PROGRESS' | 'CANCELLED' = 'IN_PROGRESS') => {
  service.listOrderSchedule.mockResolvedValue(entries);
  service.listScheduleBrigades.mockResolvedValue(brigades);
  render(<ScheduleTab orderId={1} orderStatus={orderStatus} tasks={[]} />);
  await waitFor(() => expect(screen.queryByText('Wczytywanie harmonogramu…')).not.toBeInTheDocument());
};

beforeEach(() => {
  vi.clearAllMocks();
  permissions.plan = true;
});

describe('ScheduleTab', () => {
  it('grupuje wpisy po dniu w czasie polskim', async () => {
    await renderTab([
      entry({ id: 1 }),
      entry({
        id: 2,
        startsAt: '2027-01-06T06:00:00.000Z',
        endsAt: '2027-01-06T14:00:00.000Z',
      }),
    ]);

    expect(screen.getByRole('heading', { name: /wtorek, 5 stycznia 2027/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /środa, 6 stycznia 2027/ })).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('wpis z konfliktem pokazuje ostrzeżenie o innych pracach brygady', async () => {
    await renderTab([entry({ conflicts: [2] })]);

    expect(screen.getByText('Brygada ma w tym czasie inne prace')).toBeInTheDocument();
  });

  it('koniec przed początkiem pokazuje komunikat i nie wywołuje API', async () => {
    await renderTab([]);

    fireEvent.click(screen.getByRole('button', { name: 'Dodaj wpis' }));
    fireEvent.change(screen.getByLabelText('Brygada'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Od (czas polski)'), { target: { value: '2027-01-05T15:00' } });
    fireEvent.change(screen.getByLabelText('Do (czas polski)'), { target: { value: '2027-01-05T07:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }));

    expect(await screen.findByText('Koniec musi być późniejszy niż początek.')).toBeInTheDocument();
    expect(service.createScheduleEntry).not.toHaveBeenCalled();
  });

  it('dodanie wpisu wysyła godziny wg czasu polskiego jako UTC', async () => {
    await renderTab([]);
    service.createScheduleEntry.mockResolvedValue(entry({ id: 9 }));

    fireEvent.click(screen.getByRole('button', { name: 'Dodaj wpis' }));
    fireEvent.change(screen.getByLabelText('Brygada'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Od (czas polski)'), { target: { value: '2027-01-05T07:00' } });
    fireEvent.change(screen.getByLabelText('Do (czas polski)'), { target: { value: '2027-01-05T15:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }));

    await waitFor(() => expect(service.createScheduleEntry).toHaveBeenCalledTimes(1));
    expect(service.createScheduleEntry).toHaveBeenCalledWith(1, {
      brigadeId: 5,
      orderTaskId: null,
      startsAt: '2027-01-05T06:00:00.000Z',
      endsAt: '2027-01-05T14:00:00.000Z',
      note: null,
    });
  });

  it('bez uprawnienia plan nie ma przycisków dodawania, zmiany i usuwania', async () => {
    permissions.plan = false;
    await renderTab([entry()]);

    expect(screen.queryByRole('button', { name: 'Dodaj wpis' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zmień' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Usuń' })).not.toBeInTheDocument();
  });

  it('wpis anulowany jest oznaczony i nie ma przycisków zmiany ani usunięcia', async () => {
    await renderTab([entry({ inactive: true })]);

    const card = screen.getByRole('article', { name: /Wpis EA/ });
    expect(within(card).getByText('Anulowane')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Zmień' })).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Usuń' })).not.toBeInTheDocument();
  });

  it('wpis archiwalny (brygada nieaktywna) jest oznaczony i tylko do odczytu', async () => {
    await renderTab([entry({ archived: true })]);

    const card = screen.getByRole('article', { name: /Wpis EA/ });
    expect(within(card).getByText('Archiwum – brygada nieaktywna')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Zmień' })).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Usuń' })).not.toBeInTheDocument();
  });

  it('pokazuje ostrzeżenie o dniach bez pracowników', async () => {
    await renderTab([entry({ daysWithoutMembers: ['2027-01-06'] })]);

    expect(screen.getByText(/Nikt z brygady nie pracuje w dniach: .*06\.01\.2027/)).toBeInTheDocument();
  });

  it('usunięcie wymaga potwierdzenia', async () => {
    await renderTab([entry({ id: 3 })]);
    service.removeScheduleEntry.mockResolvedValue(undefined);

    fireEvent.click(screen.getByRole('button', { name: 'Usuń' }));
    expect(screen.getByText('Usunąć wpis z harmonogramu?')).toBeInTheDocument();
    expect(service.removeScheduleEntry).not.toHaveBeenCalled();

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Usuń' }));
    await waitFor(() => expect(service.removeScheduleEntry).toHaveBeenCalledWith(3));
  });

  it('zamówienie zakończone lub anulowane nie pokazuje przycisków zmian', async () => {
    await renderTab([entry()], 'CANCELLED');

    expect(screen.queryByRole('button', { name: 'Dodaj wpis' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zmień' })).not.toBeInTheDocument();
  });
});
