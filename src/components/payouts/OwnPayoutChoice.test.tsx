import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMutation, useOptionalQuery } from '../../lib/api/react';
import type { Id, OwnPayout } from '../../lib/api/types';
import { OwnPayoutChoice } from './OwnPayoutChoice';

vi.mock('../../lib/api/react', () => ({ useOptionalQuery: vi.fn(), useMutation: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const EVENT = 'evt1' as Id<'events'>;
const save = vi.fn();
const account = { holder: 'Anna Rad', iban: 'DE89370400440532013000' };

function show(mine: OwnPayout | null) {
  vi.mocked(useOptionalQuery).mockReturnValue(mine as never);
  return render(<OwnPayoutChoice eventId={EVENT} />);
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  save.mockReset().mockResolvedValue(null);
  vi.mocked(useMutation).mockReturnValue(save as unknown as ReturnType<typeof useMutation>);
});

describe('OwnPayoutChoice', () => {
  it('saves a transfer only with an IBAN without typos', async () => {
    show({ name: 'Anna Rad' });
    expect(screen.getByRole('button', { name: 'Speichern' })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('radio', { name: /Überweisung/ }));
    expect(screen.getByLabelText('Kontoinhaber')).toHaveProperty('value', 'Anna Rad');

    const iban = screen.getByLabelText('IBAN');
    fireEvent.change(iban, { target: { value: 'DE88370400440532013000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(screen.getByText(/Diese IBAN stimmt nicht/)).toBeTruthy();
    expect(iban.getAttribute('aria-invalid')).toBe('true');
    expect(save).not.toHaveBeenCalled();

    fireEvent.change(iban, { target: { value: 'de89370400440532013000' } });
    fireEvent.blur(iban);
    expect(iban).toHaveProperty('value', 'DE89 3704 0044 0532 0130 00');
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({ eventId: EVENT, method: 'transfer', account })
    );
  });

  it('saves cash without an account', async () => {
    show({ name: 'Anna Rad' });
    fireEvent.click(screen.getByRole('radio', { name: /Bar/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ eventId: EVENT, method: 'cash' }));
  });

  it('shows the own IBAN in full and opens it to change', () => {
    show({ name: 'Anna Rad', method: 'transfer', account });
    expect(screen.getByText(/DE89 3704 0044 0532 0130 00/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ändern' }));
    expect(screen.getByLabelText('IBAN')).toHaveProperty('value', 'DE89 3704 0044 0532 0130 00');
  });

  it('cannot be changed once the file for the bank is made', () => {
    show({ name: 'Anna Rad', method: 'transfer', account, locked: 'exported' });
    expect(screen.getByText(/Die Überweisung ist vorbereitet/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ändern' })).toBeNull();
  });

  it('is fixed with the first item handed in', () => {
    show({ name: 'Anna Rad', method: 'transfer', account, locked: 'handedIn' });
    expect(screen.getByText(/Seit der Abgabe deines ersten Artikels/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ändern' })).toBeNull();
  });

  it.each([null, { name: 'A', method: 'cash', locked: 'paid' } as const])(
    'shows nothing without transfers or once paid',
    (mine) => {
      show(mine);
      expect(screen.queryByTestId('own-payout-choice')).toBeNull();
    }
  );
});
