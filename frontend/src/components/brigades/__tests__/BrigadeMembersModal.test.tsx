// src/components/brigades/__tests__/BrigadeMembersModal.test.tsx

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import brigadeService from '../../../services/brigade.service';
import { BrigadeMembersModal } from '../BrigadeMembersModal';
import type { Brigade, AvailableWorker } from '../../../types/brigade.types';

vi.mock('../../../services/brigade.service', () => ({
  default: {
    getMembers: vi.fn(),
    getAvailableWorkers: vi.fn(),
    addMember: vi.fn(),
    removeMember: vi.fn(),
    updateMember: vi.fn(),
  },
}));

const brigade = { id: 1, name: 'Brygada A', code: 'A' } as Brigade;

describe('BrigadeMembersModal - domyślna data "od"', () => {
  beforeEach(() => {
    vi.mocked(brigadeService.getMembers).mockResolvedValue([]);
    vi.mocked(brigadeService.getAvailableWorkers).mockResolvedValue([
      { id: 5, firstName: 'Jan', lastName: 'Kowalski', email: 'jan@example.pl' } as AvailableWorker,
    ]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('pole "Od" w formularzu dodawania ma dzisiejszą datę w Europe/Warsaw', async () => {
    // 31.12 23:30 UTC = 1.01 00:30 w Europe/Warsaw (UTC dałoby 2026-12-31)
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T23:30:00Z'));

    render(<BrigadeMembersModal brigade={brigade} onClose={() => {}} />);

    const addButton = await screen.findByRole('button', { name: /Dodaj Członka/ });
    fireEvent.click(addButton);

    const validFrom = document.getElementById('validFrom') as HTMLInputElement;
    expect(validFrom.value).toBe('2027-01-01');
    await waitFor(() => expect(brigadeService.getMembers).toHaveBeenCalled());
  });
});
