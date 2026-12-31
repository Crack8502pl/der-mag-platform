import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ContractDetailPage } from '../ContractDetailPage';

const { apiGet, useAuthMock } = vi.hoisted(() => ({
  apiGet: vi.fn(),
  useAuthMock: vi.fn(),
}));

vi.mock('../../../services/api', () => ({
  default: { get: apiGet, post: vi.fn() },
}));

vi.mock('../../../services/contract.service', () => ({
  default: { getContractAssets: vi.fn().mockResolvedValue([]) },
}));

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: useAuthMock,
}));

vi.mock('../../common/BackButton', () => ({
  BackButton: () => <div />,
}));

vi.mock('../../common/ModuleIcon', () => ({
  ModuleIcon: () => <div />,
}));

vi.mock('../ShipmentWizardModal', () => ({ ShipmentWizardModal: () => null }));
vi.mock('../ShipmentWizardSmokA', () => ({ ShipmentWizardSmokA: () => null }));
vi.mock('../ShipmentWizardSmokB', () => ({ ShipmentWizardSmokB: () => null }));
vi.mock('../ShipmentDataModal', () => ({ ShipmentDataModal: () => null }));
vi.mock('../wizard/steps/ShipmentWizardStep', () => ({ ShipmentWizardStep: () => null }));

const contract = {
  id: 42,
  contractNumber: 'K-2026/42',
  customName: 'Osiedle Wschód',
  status: 'ACTIVE',
  orderDate: '2026-01-10T00:00:00Z',
  managerCode: 'MK',
  projectManager: null,
  createdAt: '2026-01-10T00:00:00Z',
  updatedAt: '2026-01-11T00:00:00Z',
  subsystems: [],
};

const givePermissions = (allowed: string[]) => {
  useAuthMock.mockReturnValue({
    hasPermission: (module: string, action: string) => allowed.includes(`${module}.${action}`),
  });
};

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/contracts/42']}>
      <Routes>
        <Route path="/contracts/:id" element={<ContractDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe('ContractDetailPage – link do realizacji', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiGet.mockImplementation((url: string) => {
      if (url === '/contracts/42') return Promise.resolve({ data: { data: contract } });
      return Promise.resolve({ data: { data: [] } });
    });
  });

  it('pokazuje link do zleceń realizacji tego kontraktu z uprawnieniem realization.read', async () => {
    givePermissions(['realization.read']);
    renderPage();

    const link = await screen.findByRole('link', { name: /Realizacja/ });
    expect(link.getAttribute('href')).toBe('/realization?contractId=42');
  });

  it('nie pokazuje linku bez uprawnienia realization.read', async () => {
    givePermissions([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Dane kontraktu')).toBeTruthy());
    expect(screen.queryByRole('link', { name: /Realizacja/ })).toBeNull();
  });
});
