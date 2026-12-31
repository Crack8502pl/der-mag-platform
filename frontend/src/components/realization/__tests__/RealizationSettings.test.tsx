import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityTemplateView, CoverageRow, TypeSettingView } from '../../../types/realization.types';
import { RealizationSettingsPage } from '../RealizationSettingsPage';

const { service, permissions } = vi.hoisted(() => ({
  service: {
    listTypeSettings: vi.fn(),
    updateTypeSetting: vi.fn(),
    getCoverage: vi.fn(),
    listActivityTemplates: vi.fn(),
    createActivityTemplate: vi.fn(),
    updateActivityTemplate: vi.fn(),
    deactivateActivityTemplate: vi.fn(),
    reorderActivityTemplates: vi.fn(),
  },
  permissions: { settings: true },
}));

vi.mock('../../../services/realization.service', () => ({
  realizationService: service,
  apiErrorMessage: (error: unknown) => (error instanceof Error ? error.message : 'Nie udało się wykonać operacji.'),
}));

vi.mock('../../../hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (_module: string, action: string) => action !== 'settings' || permissions.settings,
  }),
}));

const cctv: TypeSettingView = {
  systemType: 'CCTV',
  name: 'CCTV',
  requiresPrefabrication: false,
  linearObject: false,
  gpsToleranceM: 300,
  excluded: false,
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const kabel: TypeSettingView = {
  systemType: 'KABEL',
  name: 'Kabel',
  requiresPrefabrication: true,
  linearObject: true,
  gpsToleranceM: null,
  excluded: false,
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const coverage: CoverageRow[] = [
  { taskTypeId: 1, code: 'CCTV', name: 'CCTV', activeTemplates: 2 },
  { taskTypeId: 2, code: 'KABEL', name: 'Kabel', activeTemplates: 0 },
];

const templateA: ActivityTemplateView = {
  id: 11,
  taskTypeId: 1,
  name: 'Montaż kamery',
  description: null,
  sequence: 1,
  requiresPhoto: true,
  minPhotos: 2,
  isMandatory: true,
  active: true,
};

const templateB: ActivityTemplateView = {
  id: 12,
  taskTypeId: 1,
  name: 'Test obrazu',
  description: 'Sprawdzenie ostrości',
  sequence: 2,
  requiresPhoto: false,
  minPhotos: 0,
  isMandatory: false,
  active: true,
};

const renderPage = async () => {
  render(
    <MemoryRouter>
      <RealizationSettingsPage />
    </MemoryRouter>,
  );
  await screen.findByRole('article', { name: 'Typ CCTV' });
  await screen.findByText('Montaż kamery');
};

describe('RealizationSettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permissions.settings = true;
    service.listTypeSettings.mockResolvedValue([cctv, kabel]);
    service.getCoverage.mockResolvedValue(coverage);
    service.listActivityTemplates.mockResolvedValue([templateA, templateB]);
    service.updateTypeSetting.mockImplementation(async (_systemType: string, input: object) => ({ ...cctv, ...input }));
  });

  it('obiekt liniowy ukrywa pole odległości i zapis wysyła gpsToleranceM: null', async () => {
    await renderPage();
    const card = screen.getByRole('article', { name: 'Typ CCTV' });

    expect(within(card).getByLabelText('Dopuszczalna odległość zdjęcia od zadania (m)')).toBeInTheDocument();
    fireEvent.click(within(card).getByLabelText('Obiekt liniowy (bez progu odległości)'));
    expect(within(card).queryByLabelText('Dopuszczalna odległość zdjęcia od zadania (m)')).not.toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: 'Zapisz' }));

    await waitFor(() => expect(service.updateTypeSetting).toHaveBeenCalledTimes(1));
    expect(service.updateTypeSetting).toHaveBeenCalledWith('CCTV', {
      requiresPrefabrication: false,
      linearObject: true,
      gpsToleranceM: null,
      excluded: false,
    });
  });

  it('odległość spoza zakresu 10–100 000 m pokazuje komunikat i nie zapisuje', async () => {
    await renderPage();
    const card = screen.getByRole('article', { name: 'Typ CCTV' });

    fireEvent.change(within(card).getByLabelText('Dopuszczalna odległość zdjęcia od zadania (m)'), {
      target: { value: '5' },
    });
    fireEvent.click(within(card).getByRole('button', { name: 'Zapisz' }));

    expect(await within(card).findByRole('alert')).toHaveTextContent('Podaj odległość od 10 do 100 000 m');
    expect(service.updateTypeSetting).not.toHaveBeenCalled();
  });

  it('„W dół” wysyła nową kolejność identyfikatorów czynności', async () => {
    service.reorderActivityTemplates.mockResolvedValue([templateB, templateA]);
    await renderPage();

    const items = screen.getAllByRole('listitem');
    fireEvent.click(within(items[0]).getByRole('button', { name: 'W dół' }));

    await waitFor(() => expect(service.reorderActivityTemplates).toHaveBeenCalledWith(1, [12, 11]));
  });

  it('formularz z „Wymaga zdjęcia” i minimalną liczbą 0 pokazuje komunikat walidacji', async () => {
    await renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Dodaj czynność' }));
    fireEvent.change(screen.getByLabelText('Nazwa'), { target: { value: 'Nowa czynność' } });
    fireEvent.click(screen.getByLabelText('Wymaga zdjęcia'));
    fireEvent.change(screen.getByLabelText('Minimalna liczba zdjęć'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz czynność' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Czynność wymagająca zdjęcia musi mieć co najmniej 1 wymagane zdjęcie.',
    );
    expect(service.createActivityTemplate).not.toHaveBeenCalled();
  });

  it('bez uprawnienia „Ustawienia” pola są wyłączone i nie ma przycisków zmian', async () => {
    permissions.settings = false;
    await renderPage();

    const card = screen.getByRole('article', { name: 'Typ CCTV' });
    expect(within(card).getByLabelText('Wymaga prefabrykacji')).toBeDisabled();
    expect(within(card).getByLabelText('Dopuszczalna odległość zdjęcia od zadania (m)')).toBeDisabled();
    expect(within(card).queryByRole('button', { name: 'Zapisz' })).not.toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'Dodaj czynność' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'W dół' })).not.toBeInTheDocument();
    expect(screen.getByText('Brak uprawnienia „Ustawienia” – ekran służy tylko do podglądu.')).toBeInTheDocument();
  });
});
