import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KilometrazInput } from './KilometrazInput';
import { cleanKilometrazInput, formatKilometrazDisplay } from '../contracts/wizard/utils/validation';
import { parseWizardKilometraz } from '../contracts/wizard/utils/fiberTaskUtils';
import { railwayService } from '../../services/railway.service';

vi.mock('../../services/railway.service', () => ({
  railwayService: {
    getLineByCode: vi.fn(),
    validateKilometraz: vi.fn(),
  },
}));

describe('KilometrazInput', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(railwayService.getLineByCode).mockResolvedValue({
      id: 91,
      code: '91',
      name: 'KRAKÓW GŁÓWNY - MEDYKA',
      kmFrom: -0.72,
      kmTo: 258.254,
      manager: 'PKP PLK S.A.',
    });
    vi.mocked(railwayService.validateKilometraz).mockResolvedValue({
      valid: true,
      min: -0.72,
      max: 258.254,
    });
  });

  it('preserves negative decimal kilometre values and displays the line range', async () => {
    const onChange = vi.fn();
    const view = render(<KilometrazInput value="" onChange={onChange} lineCode="91" />);

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '-0,305' } });
    expect(onChange).toHaveBeenLastCalledWith('-0,305');
    expect(cleanKilometrazInput('-0,305')).toBe('-0,305');
    expect(formatKilometrazDisplay('-0,305')).toBe('-0,305');
    expect(cleanKilometrazInput('123+456')).toBe('123,456');
    expect(parseWizardKilometraz('-0,305')).toBe(-0.305);
    expect(await screen.findByText(/Dozwolony zakres linii 91: -0,72–258,254 km/)).toBeTruthy();

    view.rerender(<KilometrazInput value="-0,305" onChange={onChange} lineCode="91" />);
    fireEvent.blur(screen.getByRole('textbox'));
    await waitFor(() => expect(railwayService.validateKilometraz).toHaveBeenCalledWith(-0.305, '91'));
  });

  it('shows an out-of-range validation message', async () => {
    vi.mocked(railwayService.validateKilometraz).mockResolvedValue({
      valid: false,
      min: -0.72,
      max: 258.254,
      message: 'Kilometraż 300 jest poza zakresem linii 91.',
    });
    render(<KilometrazInput value="300" onChange={vi.fn()} lineCode="91" />);

    fireEvent.blur(screen.getByRole('textbox'));
    expect(await screen.findByRole('alert')).toHaveTextContent('poza zakresem linii 91');
  });

  it('shows network validation errors with a retry action', async () => {
    vi.mocked(railwayService.validateKilometraz)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ valid: true, min: 0, max: 10 });
    render(<KilometrazInput value="1" onChange={vi.fn()} lineCode="91" />);

    fireEvent.blur(screen.getByRole('textbox'));
    const retry = await screen.findByRole('button', { name: 'Ponów' });
    fireEvent.click(retry);

    await waitFor(() => expect(railwayService.validateKilometraz).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/Nie udało się zweryfikować/)).toBeNull();
  });

  it('shows line loading errors and retries the request', async () => {
    vi.mocked(railwayService.getLineByCode)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        id: 91,
        code: '91',
        name: 'KRAKÓW GŁÓWNY - MEDYKA',
        kmFrom: -0.72,
        kmTo: 258.254,
        manager: 'PKP PLK S.A.',
      });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<KilometrazInput value="" onChange={vi.fn()} lineCode="91" />);

    const retry = await screen.findByRole('button', { name: 'Ponów' });
    expect(screen.getByRole('alert')).toHaveTextContent('Nie udało się pobrać zakresu linii');
    fireEvent.click(retry);

    await waitFor(() => expect(railwayService.getLineByCode).toHaveBeenCalledTimes(2));
    await screen.findByText(/Dozwolony zakres linii 91/);
    consoleError.mockRestore();
  });
});
