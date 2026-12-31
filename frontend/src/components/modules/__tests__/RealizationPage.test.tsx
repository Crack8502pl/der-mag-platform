import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RealizationPage } from '../RealizationPage';

const { listOrders, createOrder, getContracts, getContract, usePermissionsMock } = vi.hoisted(() => ({
  listOrders: vi.fn(),
  createOrder: vi.fn(),
  getContracts: vi.fn(),
  getContract: vi.fn(),
  usePermissionsMock: vi.fn(),
}));

vi.mock('../../../services/realization.service', () => ({
  realizationService: { listOrders, createOrder },
  apiErrorMessage: () => 'Nie udało się wykonać operacji.',
}));

vi.mock('../../../services/contract.service', () => ({
  default: { getContracts, getContract },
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
    getContract.mockImplementation(async (id: number) => ({
      id,
      contractNumber: id === 7 ? 'K-2026/07' : 'K-2025/99',
      customName: 'Kontrakt testowy',
    }));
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

  it('filtr kontraktu pokazuje numer kontraktu, nie jego identyfikator, także przy pustej liście', async () => {
    renderPage('/realization?contractId=7');

    expect(await screen.findByText('Brak zleceń realizacji.')).toBeInTheDocument();
    expect(getContract).toHaveBeenCalledWith(7);
    expect(screen.getByText('Kontrakt: K-2026/07')).toBeInTheDocument();
    expect(screen.queryByText(/Kontrakt: 7$/)).not.toBeInTheDocument();
  });

  it('w trakcie ładowania filtr nie pokazuje identyfikatora technicznego', async () => {
    getContract.mockReturnValue(new Promise(() => {}));
    renderPage('/realization?contractId=7');

    expect(await screen.findByText('Kontrakt: …')).toBeInTheDocument();
    expect(screen.queryByText('Kontrakt: 7')).not.toBeInTheDocument();
  });

  it('okno nowego zlecenia: wyszukuje kontrakty po stronie serwera z limitem i frazą', async () => {
    givePermissions(['realization.plan']);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Nowe zlecenie' }));
    fireEvent.change(screen.getByLabelText('Szukaj kontraktu'), { target: { value: 'K-2025' } });

    await waitFor(() => expect(getContracts).toHaveBeenCalledWith({ search: 'K-2025', limit: 20 }));
  });

  it('okno nowego zlecenia: kontrakt z adresu spoza pierwszej strony jest dociągany i można zapisać zlecenie', async () => {
    givePermissions(['realization.plan']);
    renderPage('/realization?contractId=99');

    fireEvent.click(await screen.findByRole('button', { name: 'Nowe zlecenie' }));
    await screen.findByRole('option', { name: /K-2025\/99/ });
    fireEvent.change(screen.getByLabelText('Tytuł'), { target: { value: 'Montaż' } });
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz zlecenie' }));

    await waitFor(() => expect(createOrder).toHaveBeenCalledWith(expect.objectContaining({ contractId: 99 })));
    expect(getContract).toHaveBeenCalledWith(99);
  });

  it('okno nowego zlecenia: gdy kontraktu z adresu nie ma na liście, zapis jest zablokowany', async () => {
    givePermissions(['realization.plan']);
    getContract.mockRejectedValue(new Error('404'));
    renderPage('/realization?contractId=99');

    fireEvent.click(await screen.findByRole('button', { name: 'Nowe zlecenie' }));
    fireEvent.change(screen.getByLabelText('Tytuł'), { target: { value: 'Montaż' } });
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz zlecenie' }));

    expect(await screen.findByText('Wybrany kontrakt nie jest na liście. Wybierz kontrakt ponownie.')).toBeInTheDocument();
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('ukryte skróty „Moje zadania” i „Do odbioru” nie są pokazywane, nawet z uprawnieniem execute', async () => {
    givePermissions(['realization.execute', 'realization.settings']);
    renderPage();

    await screen.findByText('Brak zleceń realizacji.');
    expect(screen.queryByRole('link', { name: 'Moje zadania' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Do odbioru' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ustawienia' })).toBeInTheDocument();
  });
});
