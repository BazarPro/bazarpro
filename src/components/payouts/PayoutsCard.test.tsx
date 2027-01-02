import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../lib/api/functions';
import { useApiClient, useMutation, useOptionalQuery } from '../../lib/api/react';
import type { Id, Payout, PayoutOverview } from '../../lib/api/types';
import { savePdf } from '../../lib/saveFile';
import { PayoutsCard } from './PayoutsCard';

vi.mock('../../lib/api/react', () => ({
  useApiClient: vi.fn(),
  useOptionalQuery: vi.fn(),
  useMutation: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../../lib/saveFile', () => ({ saveFile: vi.fn(), savePdf: vi.fn() }));

const EVENT = 'evt1' as Id<'events'>;
const DAY = 86_400_000;
const calls: Record<string, ReturnType<typeof vi.fn>> = {};
const query = vi.fn();

const payout = (sellerNumber: number, rest: Partial<Payout>): Payout => ({
  sellerId: `u${sellerNumber}` as Id<'users'>,
  sellerNumber,
  name: `Person ${sellerNumber}`,
  amount: 10,
  group: 'cash',
  paidByTransfer: false,
  inFile: false,
  ...rest,
});
const PAYOUTS = [
  payout(1, { group: 'transfer', holder: 'Anna Rad', iban: 'DE•• •••• 3000', amount: 40.5 }),
  payout(2, { group: 'transfer', holder: 'Ben Ski', iban: 'AT•• •••• 3201', inFile: true }),
  payout(3, {}),
  payout(4, { group: 'missing' }),
  payout(5, { group: 'paid', paidByTransfer: true }),
];

function show(rest: Partial<PayoutOverview> = {}, incomplete = false) {
  const overview: PayoutOverview = {
    title: 'Kinderbasar',
    endDate: Date.now() - DAY,
    asOf: Date.now(),
    bankTransfer: true,
    payouts: PAYOUTS,
    exports: [],
    mayExport: true,
    ...rest,
  };
  vi.mocked(useOptionalQuery).mockReturnValue(overview as never);
  query.mockResolvedValue(overview);
  render(
    <MemoryRouter>
      <PayoutsCard eventId={EVENT} incomplete={incomplete} />
    </MemoryRouter>
  );
}
const openPrints = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Umschläge & Unterschriften' }));
const dialog = () => within(screen.getByRole('dialog'));
const figures = () => screen.getByTestId('payout-figures').textContent;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useApiClient).mockReturnValue({ query } as never);
  vi.mocked(useMutation).mockImplementation(((fn: never) => {
    const name = getFunctionName(fn);
    return (calls[name] ??= vi.fn());
  }) as never);
});

describe('prints for cash (#429)', () => {
  it('previews labels and list of the same payouts and downloads the current ones', async () => {
    show();
    openPrints();
    expect(figures()).toContain('1 Auszahlung');
    expect(figures()).toContain('Stand: ');
    const preview = screen.getByTestId('print-preview');
    await waitFor(() => expect(preview.textContent).toBe('Nr. 3Person 310,00 €'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Name aufdrucken' }));
    expect(preview.textContent).toBe('Nr. 310,00 €');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Unterschriftenliste' }));
    expect(preview.textContent).toContain('Betrag erhalten (Unterschrift)');
    expect(preview.textContent).not.toContain('Person');
    fireEvent.click(screen.getByRole('button', { name: 'PDF herunterladen' }));
    await waitFor(() => expect(savePdf).toHaveBeenCalledOnce());
    expect(query).toHaveBeenCalledOnce();

    // Which notes and coins to fetch for the envelopes
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Scheine und Münzen' }));
    expect(screen.getByTestId('cash-pieces').textContent).toBe('1 ×10 €10,00 €');
    expect(preview.textContent).toContain('1 × 10 €');
  });

  it('pays everyone undecided in cash with one click', async () => {
    show();
    openPrints();
    calls['payouts.payMissingInCash'].mockResolvedValue({ changed: 1 });
    const notice = dialog().getByText('1 Verkäufer fehlt hier (10,00 €)').closest('[role=note]')!;
    fireEvent.click(
      within(notice as HTMLElement).getByRole('button', { name: /Barzahlung eintragen/ })
    );
    await waitFor(() =>
      expect(calls['payouts.payMissingInCash']).toHaveBeenCalledWith({
        eventId: EVENT,
        sellerIds: ['u4'],
      })
    );
  });

  it('warns when cash was in a file for the bank before', () => {
    show({ payouts: [payout(3, { exportedAt: 1 })] });
    openPrints();
    expect(screen.getByText(/Nr. 3 stand schon in einer Datei/)).toBeTruthy();
  });
});

it('leads to the transfers and says what the bank has already (#421)', () => {
  show();
  expect(screen.getByText('2 Verkäufer, 50,50 €')).toBeTruthy();
  expect(screen.getByText(/^1 davon unterwegs, 10,00 €/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Zu den Überweisungen' })).toHaveProperty(
    'pathname',
    '/events/view/evt1/transfers'
  );
});

it('names in the card who has not chosen; nothing is not the word for their money', () => {
  show({ payouts: [payout(4, { group: 'missing' })] });
  expect(screen.getByText('1 Verkäufer fehlt hier (10,00 €)')).toBeTruthy();
  expect(screen.getAllByText('Noch niemand')).toHaveLength(2);
  expect(screen.queryByText('Nichts offen')).toBeNull();
});

it('offers no transfers where the bazaar has none, and waits for sales of the device', () => {
  show({ bankTransfer: false }, true);
  expect(screen.queryByRole('link', { name: 'Zu den Überweisungen' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Umschläge & Unterschriften' })).toHaveProperty(
    'disabled',
    true
  );
});
