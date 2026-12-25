import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import i18n from '../../../../../i18n';
import { getFunctionName } from '../../../../../lib/api/functions';
import { useMutation, useQuery } from '../../../../../lib/api/react';
import { SaleConflictsCard } from './SaleConflictsCard';

vi.mock('../../../../../lib/api/react', () => ({
  useMutation: vi.fn(() => vi.fn()),
  useQuery: vi.fn(),
}));

const refused = (row: object) => ({
  _id: 'a1',
  name: 'eventProducts.updateProductStatus',
  label: 'Ski',
  error: 'offline.notReplayable',
  errorMessage: 'Gespeicherter Text',
  doneAt: 1_700_000_000_000,
  ...row,
});

function showing(
  failed: object[],
  conflicts: object[] = [],
  { history = false, canResolve = true } = {}
) {
  vi.mocked(useQuery).mockImplementation(((fn: unknown) =>
    getFunctionName(fn) === 'offline.getFailedActions' ? failed : conflicts) as typeof useQuery);
  return render(
    <SaleConflictsCard eventId={'evt1' as never} canResolve={canResolve} history={history} />
  );
}

const conflict = (row: object) => ({
  _id: 'c1',
  title: 'Ski',
  amount: 20,
  reason: 'product.notForSale',
  soldAt: 1_700_000_000_000,
  paymentMethod: 'cash',
  ...row,
});

describe('SaleConflictsCard', () => {
  it('shows why an offline action was refused in the language of the app', async () => {
    await i18n.changeLanguage('en');
    showing([refused({ errorParams: {} })]);
    expect(
      screen.getByText(/This action cannot be replayed offline\./, { exact: false })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Gespeicherter Text/)).toBeNull();
    await i18n.changeLanguage('de');
  });

  it('names the SumUp payment of a card sale, so the team refunds it there', () => {
    showing(
      [],
      [
        conflict({ _id: 'c1', paymentMethod: 'card', cardTransactionCode: 'TEENSK4W2K' }),
        conflict({ _id: 'c2', title: 'Helm' }),
      ]
    );
    expect(
      screen.getByText(/Bitte dem Käufer über SumUp erstatten \(Zahlung TEENSK4W2K\)/)
    ).toBeInTheDocument();
    // The cash sale names no card
    expect(screen.getAllByText(/Karte/)).toHaveLength(1);
  });

  const known = { cashier: 'Tarek', validReceipt: '3B8E-1600', validCashier: 'Sofie', amount: 3 };

  it('says who has how much too much and which receipt counts (#488)', () => {
    showing([], [conflict(known)]);
    expect(
      screen.getByText('Kasse Tarek hat 3,00 € zu viel. Bitte dem Käufer zurückgeben.')
    ).toBeInTheDocument();
    expect(screen.getByText('Gültig ist Beleg 3B8E-1600 von Sofie.')).toBeInTheDocument();
  });

  it('gives back only the commission of a direct sale, to the seller who paid it', () => {
    showing([], [conflict({ ...known, amount: 80, directSale: true, taken: 8 })]);
    expect(
      screen.getByText('Kasse Tarek hat 8,00 € zu viel. Bitte dem Verkäufer zurückgeben.')
    ).toBeInTheDocument();
    expect(screen.queryByText('80,00 €')).toBeNull();
  });

  it.each([
    ['Ja, zurückgegeben', true],
    ['Nein, nicht zurückgegeben', false],
  ])('asks whether the money went back: %s', async (button, refunded) => {
    const resolve = vi.fn(async () => ({ success: true }));
    vi.mocked(useMutation).mockReturnValue(resolve as unknown as ReturnType<typeof useMutation>);
    showing([], [conflict(known)]);
    fireEvent.click(screen.getByRole('button', { name: 'Erledigt' }));
    expect(resolve).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog', { name: 'Geld zurückgegeben?' });
    expect(dialog).toHaveTextContent('Ski: Hat der Käufer die 3,00 € zurückbekommen?');
    fireEvent.click(within(dialog).getByRole('button', { name: button }));
    await waitFor(() => expect(resolve).toHaveBeenCalledWith({ conflictId: 'c1', refunded }));
  });

  it('keeps what was settled to look up, where the money is counted', () => {
    const settled = [
      conflict({ ...known, resolvedAt: 1, resolvedBy: 'Lena', refunded: true }),
      conflict({ ...known, _id: 'c2', resolvedAt: 1, refunded: false }),
    ];
    const { unmount } = showing([], settled);
    expect(screen.queryByText('2 geklärte Konflikte')).toBeNull();
    unmount();
    showing([], settled, { history: true });
    expect(screen.getByText('2 geklärte Konflikte')).toBeInTheDocument();
    expect(screen.getByText('Geld zurückgegeben')).toBeInTheDocument();
    expect(screen.getByText(/^Geklärt .* von Lena$/)).toBeInTheDocument();
    expect(
      screen.getByText('Nicht zurückgegeben, 3,00 € bleiben zu viel in der Kasse')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erledigt' })).toBeNull();
  });

  it('shows the stored text of actions refused before the parameters were kept', () => {
    showing([refused({})]);
    expect(screen.getByText(/Gespeicherter Text/)).toBeInTheDocument();
  });

  it('is settled only by who may pay out; the others read whom to ask (#481)', () => {
    const { unmount } = showing([], [conflict({})]);
    expect(screen.getByRole('button', { name: 'Erledigt' })).toBeInTheDocument();
    unmount();
    showing([], [conflict({})], { canResolve: false });
    expect(screen.queryByRole('button', { name: 'Erledigt' })).toBeNull();
    expect(
      screen.getByText(/Als erledigt markieren kann das der Veranstalter/)
    ).toBeInTheDocument();
  });
});
