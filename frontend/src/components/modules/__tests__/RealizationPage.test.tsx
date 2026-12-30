import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RealizationPage } from '../RealizationPage';

const { listOrders, createOrder, getContracts, usePermissionsMock } = vi.hoisted(() => ({
  listOrders: vi.fn(),
  createOrder: vi.fn(),
  getContracts: vi.fn(),
  usePermissionsMock: vi.fn(),
}));

vi.mock('../../../services/realization.service', () => ({
  realizationService: { listOrders, createOrder },
  apiErrorMessage: () => 'Nie udało się wykonać operacji.',
}));

vi.mock('../../../services/contract.service', () => ({
  default: { getContracts },
}));

vi.mock('../../../hooks/usePermissions', () => ({
  usePermissions: usePermissionsMock,
}));

vi.mock('../../common/BackButton', () => ({
  BackButton: ({ to }: { to?: string }) => <div data-testid="back-button" data-to={to} />,
}));

vi.mock('../../common/ModuleIcon', () => ({
  ModuleIcon: ({ emoji }: { emoji: string }) => <div>{emoji}</div>,
}));

const givePermissions = (allowed: string[]) => {
  usePermissionsMock.mockReturnValue({
    hasPermission: (module: string, action: string) => allowed.includes(`${module}.${action}`),
  });
};

const order = {
  id: 1,
  orderNumber: 'ZL-001',
  contractId: 7,
  contractNumber: 'K-2026/07',
  contractName: 'Osiedle Północ',
  title: 'Montaż kamer',
  status: 'IN_PROGRESS',
  statusLabel: 'W realizacji',
  plannedStartAt: null,
  plannedEndAt: null,
  taskCount: 5,
  progressPercent: 40,
};

const renderPage = (route = '/realization') =>
  render(
    <MemoryRouter initialEntries={[route]}>
      <RealizationPage />
    </MemoryRouter>,
  );

describe('RealizationPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    givePermissions([]);
    listOrders.mockResolvedValue([]);
    createOrder.mockResolvedValue({});
    getContracts.mockResolvedValue({
      data: [
        { id: 7, contractNumber: 'K-2026/07', customName: 'Osiedle Północ' },
        { id: 8, contractNumber: 'K-2026/08', customName: 'Hala Wschód' },
      ],
      count: 2,
    });
  });

  it('pokazuje karty z numerem, etykietą statusu PL i postępem', async () => {
    listOrders.mockResolvedValue([order]);
    renderPage();

    const card = await screen.findByRole('link', { name: /ZL-001/ });
    expect(within(card).getByText('Montaż kamer')).toBeInTheDocument();
    expect(within(card).getByText('W realizacji')).toBeInTheDocument();
    expect(within(card).getByText('40%')).toBeInTheDocument();
  });

  it('bez uprawnienia plan nie pokazuje przycisku „Nowe zlecenie”', async () => {
    givePermissions([]);
    renderPage();

    await screen.findByText('Brak zleceń realizacji.');
    expect(screen.queryByRole('button', { name: 'Nowe zlecenie' })).not.toBeInTheDocument();
  });

  it('z uprawnieniem plan przycisk „Nowe zlecenie” otwiera okno', async () => {
    givePermissions(['realization.plan']);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Nowe zlecenie' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('parametr contractId z adresu przekazuje filtr do listOrders', async () => {
    renderPage('/realization?contractId=7');

    await screen.findByText('Brak zleceń realizacji.');
    expect(listOrders).toHaveBeenCalledWith({ contractId: 7 });
  });

  it('pusta lista pokazuje komunikat i stopkę o serwis.dermag.lan', async () => {
    renderPage();

    expect(await screen.findByText('Brak zleceń realizacji.')).toBeInTheDocument();
    expect(screen.getByText(/serwis\.dermag\.lan/)).toBeInTheDocument();
  });

  it('okno nowego zlecenia: tytuł krótszy niż 3 znaki daje błąd i nie wywołuje createOrder', async () => {
    givePermissions(['realization.plan']);
    renderPage('/realization?contractId=7');

    fireEvent.click(await screen.findByRole('button', { name: 'Nowe zlecenie' }));
    fireEvent.change(screen.getByLabelText('Tytuł'), { target: { value: 'ab' } });
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz zlecenie' }));

    expect(await screen.findByText('Tytuł musi mieć co najmniej 3 znaki.')).toBeInTheDocument();
    expect(createOrder).not.toHaveBeenCalled();
  });
});
