import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RailwayLineSelect } from './RailwayLineSelect';
import { railwayService } from '../../services/railway.service';

vi.mock('../../services/railway.service', () => ({
  railwayService: {
    searchLines: vi.fn(),
    getLineByCode: vi.fn(),
    searchStations: vi.fn(),
    getStationsForLine: vi.fn(),
    validateKilometraz: vi.fn(),
  },
}));

describe('RailwayLineSelect', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows loading errors and retries line search', async () => {
    vi.mocked(railwayService.searchLines)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([]);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<RailwayLineSelect value="" onChange={vi.fn()} />);
    fireEvent.focus(screen.getByRole('textbox'));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    const retry = screen.getByRole('button', { name: 'Ponów' });
    expect(screen.getByRole('alert')).toHaveTextContent('Nie udało się załadować linii kolejowych');
    fireEvent.click(retry);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(railwayService.searchLines).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
    consoleError.mockRestore();
  });

  it('lists inactive lines and their corridor labels', async () => {
    vi.mocked(railwayService.searchLines).mockResolvedValue([{
      id: 1,
      code: '1',
      name: 'WARSZAWA ZACHODNIA - KATOWICE',
      kmFrom: 2.405,
      kmTo: 318.686,
      manager: 'PKP PLK S.A.',
      active: false,
      corridorSegments: [{
        id: 5,
        segmentOrder: 1,
        corridor: { id: 1, code: 'E 65', type: 'AGC', name: 'Korytarz E 65', derived: true },
      }],
    }]);
    render(<RailwayLineSelect value="" onChange={vi.fn()} />);
    fireEvent.focus(screen.getByRole('textbox'));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });

    expect(screen.getByRole('button', { name: /^1\s*—\s*WARSZAWA ZACHODNIA - KATOWICE/ })).toBeTruthy();
    expect(screen.getAllByText('E 65').length).toBeGreaterThan(0);
    expect(screen.getByText('Nieaktywna')).toBeTruthy();
    expect(railwayService.searchLines).toHaveBeenCalledWith(undefined, { active: 'all', corridor: undefined });
  });
});
