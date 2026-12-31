import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { realizationService } from '../../../services/realization.service';
import type { ExtraWorkDayView } from '../../../types/realization.types';
import { RealizationPage } from '../../modules/RealizationPage';
import { ExtraDaysSection } from '../ExtraDaysSection';
import { isAfterDeadline, isFreeDay } from '../extraDayRules';
import { LateExtraDaysPage } from '../LateExtraDaysPage';

const permissions = vi.hoisted(() => ({ lateReport: false }));

vi.mock('../../../hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (module: string, action: string) =>
      module === 'realization' && action === 'lateReport' && permissions.lateReport,
  }),
}));

vi.mock('../../../services/realization.service', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../services/realization.service')>();
  return {
    ...actual,
    realizationService: {
      listOrders: vi.fn(),
      listExtraDays: vi.fn(),
      listExtraDayCandidates: vi.fn(),
      addExtraDay: vi.fn(),
      removeExtraDay: vi.fn(),
      getLateExtraDays: vi.fn(),
    },
  };
});

const service = vi.mocked(realizationService);

const extraDay = (overrides: Partial<ExtraWorkDayView> = {}): ExtraWorkDayView => ({
  id: 7,
  brigadeMemberId: 2,
  memberName: 'Jan Monter',
  brigadeId: 1,
  brigadeName: 'Ekipa Alfa',
  date: '2027-01-09',
  orderId: 1,
  reason: null,
  late: false,
  createdById: 1,
  createdByName: 'Anna Planista',
  createdAt: '2026-12-28T11:00:00.000Z',
  removedAt: null,
  removedById: null,
  removedByName: null,
  removalReason: null,
  removalLate: null,
  ...overrides,
});

const onChanged = vi.fn();

const renderSection = async (days: ExtraWorkDayView[], canPlan = true) => {
  service.listExtraDays.mockResolvedValue(days);
  render(<ExtraDaysSection orderId={1} canPlan={canPlan} canAdd={canPlan} onChanged={onChanged} />);
  await waitFor(() => expect(screen.queryByText('Wczytywanie dodatkowych dni…')).not.toBeInTheDocument());
};

const openAdd = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Dodaj dzień' }));
  await screen.findByRole('option', { name: 'Jan Monter – Ekipa Alfa' });
  fireEvent.change(screen.getByLabelText('Osoba'), { target: { value: '2' } });
};

const setDate = (value: string) =>
  fireEvent.change(screen.getByLabelText('Data (sobota, niedziela lub święto)'), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  permissions.lateReport = false;
  // Poniedziałek 28.12.2026: blok 01–03.01.2027 jest w terminie do 29.12.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T12:00:00+01:00'));
  service.listExtraDayCandidates.mockResolvedValue([
    { brigadeMemberId: 2, firstName: 'Jan', lastName: 'Monter', brigadeId: 1, brigadeName: 'Ekipa Alfa' },
  ]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('termin dodatkowego dnia', () => {
  it.each([
    ['2027-01-02', '2026-12-29T23:59:00+01:00', '2026-12-30T00:00:00+01:00'],
    ['2027-01-09', '2027-01-06T23:59:00+01:00', '2027-01-07T00:00:00+01:00'],
    ['2027-01-06', '2027-01-03T23:59:00+01:00', '2027-01-04T00:00:00+01:00'],
  ])('%s: ostatni dzień w terminie i pierwszy po terminie', (day, inTime, late) => {
    expect(isAfterDeadline(day, new Date(inTime))).toBe(false);
    expect(isAfterDeadline(day, new Date(late))).toBe(true);
  });

  it('dni wolne: weekend i święta ruchome, bez dnia roboczego', () => {
    expect(['2027-01-02', '2027-03-29', '2027-05-27'].map(isFreeDay)).toEqual([true, true, true]);
    expect(isFreeDay('2027-01-04')).toBe(false);
  });
});

describe('dodatkowe dni w harmonogramie', () => {
  it('w terminie opis jest zalecany, a dzień można dodać bez niego', async () => {
    await renderSection([]);
    service.addExtraDay.mockResolvedValue(extraDay());
    await openAdd();
    setDate('2027-01-09');

    expect(screen.getByLabelText('Opis (zalecany)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(service.addExtraDay).toHaveBeenCalledWith(1, { brigadeMemberId: 2, date: '2027-01-09', reason: undefined });
  });

  it('po terminie opis jest wymagany', async () => {
    vi.setSystemTime(new Date('2026-12-30T08:00:00+01:00'));
    await renderSection([]);
    await openAdd();
    setDate('2027-01-02');

    expect(screen.getByLabelText('Opis (wymagany)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Po terminie wymagany jest opis');
    expect(service.addExtraDay).not.toHaveBeenCalled();
  });

  it('dzień roboczy nie jest wysyłany', async () => {
    await renderSection([]);
    await openAdd();
    setDate('2027-01-04');
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }));

    expect(screen.getByRole('alert')).toHaveTextContent('tylko na sobotę, niedzielę lub święto');
    expect(service.addExtraDay).not.toHaveBeenCalled();
  });

  it('wycofanie pokazuje błąd z API w oknie', async () => {
    await renderSection([extraDay()]);
    service.removeExtraDay.mockRejectedValue({ response: { data: { message: 'Po terminie dni zmienia tylko kierownik.' } } });

    fireEvent.click(screen.getByRole('button', { name: 'Wycofaj' }));
    fireEvent.click(screen.getByRole('button', { name: 'Wycofaj dzień' }));

    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('tylko kierownik');
    expect(service.removeExtraDay).toHaveBeenCalledWith(7, undefined);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('wycofany dzień zostaje w historii bez przycisku; bez plan brak akcji', async () => {
    await renderSection([extraDay({ removedAt: '2026-12-28T12:00:00.000Z', removedByName: 'Anna Planista' })]);

    expect(screen.getByText(/Wycofano: 28\.12\.2026/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Wycofaj' })).not.toBeInTheDocument();
  });

  it('bez uprawnienia plan nie ma przycisków', async () => {
    await renderSection([extraDay()], false);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('Dodania po terminie', () => {
  it.each([false, true])('skrót widoczny tylko z lateReport (%s)', async allowed => {
    permissions.lateReport = allowed;
    service.listOrders.mockResolvedValue([]);
    render(<MemoryRouter><RealizationPage /></MemoryRouter>);
    await screen.findByText('Brak zleceń realizacji.');

    expect(screen.queryByRole('link', { name: 'Dodania po terminie' }) !== null).toBe(allowed);
  });

  it('pobiera zakres i pokazuje listę oraz liczbę na osobę', async () => {
    service.getLateExtraDays.mockResolvedValue({
      events: [{
        extraDayId: 7, action: 'add', date: '2027-01-02', orderId: 1, orderNumber: 'ZL-001', memberName: 'Jan Monter',
        userId: 2, userName: 'Piotr Kierownik', at: '2026-12-30T07:00:00.000Z', reason: 'Awaria centrali',
      }],
      counts: [{ userId: 2, userName: 'Piotr Kierownik', count: 1 }],
    });
    render(<MemoryRouter><LateExtraDaysPage /></MemoryRouter>);

    fireEvent.change(screen.getByLabelText('Dzień pracy od'), { target: { value: '2027-01-01' } });
    fireEvent.change(screen.getByLabelText('Dzień pracy do'), { target: { value: '2027-01-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pokaż' }));

    expect(await screen.findByText('Piotr Kierownik: 1')).toBeInTheDocument();
    expect(screen.getByText('Kiedy: 30.12.2026, 08:00')).toBeInTheDocument();
    expect(service.getLateExtraDays).toHaveBeenCalledWith('2027-01-01', '2027-01-31');
  });
});
