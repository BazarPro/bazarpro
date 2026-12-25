import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../lib/api/functions';
import { useApiClient, useMutation, useOptionalQuery } from '../../lib/api/react';
import type { Id, Payout, PayoutOverview } from '../../lib/api/types';
import { downloadPayoutPdf } from '../../lib/payoutPrintsPdf';
import { saveFile } from '../../lib/saveFile';
import { PayoutsCard } from './PayoutsCard';

vi.mock('../../lib/api/react', () => ({
  useApiClient: vi.fn(),
  useOptionalQuery: vi.fn(),
  useMutation: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../../lib/saveFile', () => ({ saveFile: vi.fn(), savePdf: vi.fn() }));
vi.mock('../../lib/payoutPrintsPdf', () => ({ downloadPayoutPdf: vi.fn() }));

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
const openFile = () => fireEvent.click(screen.getByRole('button', { name: 'Datei für die Bank' }));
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

describe('file for the bank (#421)', () => {
  it('previews who is in it and keeps the others apart', () => {
    show();
    openFile();
    expect(figures()).toContain('1 Überweisung');
    expect(figures()).toContain('40,50 €');
    expect(dialog().getByText('1 Verkäufer fehlt hier (10,00 €)')).toBeTruthy();
    expect(screen.getByText('Nicht in der Datei: 1 bar (10,00 €)')).toBeTruthy();
    expect(screen.getByText('Nicht in der Datei: 1 schon abgerechnet (10,00 €)')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /aus einer früheren Datei/ }));
    expect(figures()).toContain('2 Überweisungen');
    expect(figures()).toContain('50,50 €');
  });

  it('asks for the own account, then makes the file with what was previewed', async () => {
    show();
    openFile();
    const make = calls['payouts.exportTransfers'];
    make.mockResolvedValue({ messageId: 'BP1', xml: '<Document/>', payments: 1, total: 40.5 });
    const button = screen.getByRole('button', { name: 'Datei herunterladen' });
    fireEvent.click(button);
    expect(screen.getByText('Gib die IBAN an.')).toBeTruthy();
    expect(make).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Kontoinhaber'), { target: { value: 'Elternkreis' } });
    fireEvent.change(screen.getByLabelText('IBAN'), {
      target: { value: 'DE02 1203 0000 0000 2020 51' },
    });
    fireEvent.click(button);
    await waitFor(() =>
      expect(make).toHaveBeenCalledWith({
        eventId: EVENT,
        payer: { holder: 'Elternkreis', iban: 'DE02120300000000202051' },
        again: false,
        payments: 1,
        total: 40.5,
      })
    );
    expect(await screen.findByText('Datei erstellt')).toBeTruthy();
    expect(vi.mocked(saveFile).mock.calls[0][1]).toBe('Ueberweisungen-Kinderbasar-BP1.xml');
  });

  it('takes the stored account and lists the files so far', () => {
    show({
      payer: { holder: 'Elternkreis', iban: 'DE•• •••• 2051' },
      exports: [
        { _id: 'x', createdAt: 0, createdBy: 'Olga', messageId: 'BP0', payments: 3, total: 9 },
      ],
    });
    openFile();
    expect(screen.queryByLabelText('IBAN')).toBeNull();
    expect(screen.getByText('DE•• •••• 2051')).toBeTruthy();
    expect(screen.getByTestId('payout-exports').textContent).toContain(
      'Olga · 3 Überweisungen · BP0'
    );
  });

  it('says when a payout is no longer what the file says', () => {
    show({
      payouts: [payout(2, { group: 'transfer', inFile: true, amount: 54, exportedAmount: 45 })],
    });
    openFile();
    expect(screen.getByText('Nr. 2: 45,00 € in der Datei, jetzt 54,00 €')).toBeTruthy();
  });

  it('is there only after the bazaar', () => {
    show({ endDate: Date.now() + DAY });
    openFile();
    expect(screen.getByRole('button', { name: 'Datei herunterladen' })).toHaveProperty(
      'disabled',
      true
    );
  });
});

describe('prints for cash (#429)', () => {
  it('previews labels and list of the same payouts and downloads the current ones', async () => {
    show();
    openPrints();
    expect(figures()).toContain('1 Auszahlung');
    expect(figures()).toContain('Stand: ');
    const preview = screen.getByTestId('payout-preview');
    expect(preview.textContent).toBe('Nr. 3Person 310,00 €');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Name aufdrucken' }));
    expect(preview.textContent).toBe('Nr. 310,00 €');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Unterschriftenliste' }));
    expect(preview.textContent).toContain('Betrag erhalten (Unterschrift)');
    expect(preview.textContent).not.toContain('Person');
    fireEvent.click(screen.getByRole('button', { name: 'PDF herunterladen' }));
    await waitFor(() => expect(downloadPayoutPdf).toHaveBeenCalledOnce());
    expect(query).toHaveBeenCalledOnce();
  });

  it('pays everyone undecided in cash with one click', async () => {
    show();
    openPrints();
    calls['payouts.payMissingInCash'].mockResolvedValue({ changed: 1 });
    const notice = dialog().getByText('1 Verkäufer fehlt hier (10,00 €)').closest('[role=note]')!;
    fireEvent.click(within(notice as HTMLElement).getByRole('button', { name: /Alle bar/ }));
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

it('names in the card who has not chosen; nothing is not the word for their money', () => {
  show({ payouts: [payout(4, { group: 'missing' })] });
  expect(screen.getByText('1 Verkäufer fehlt hier (10,00 €)')).toBeTruthy();
  expect(screen.getAllByText('Noch niemand')).toHaveLength(2);
  expect(screen.queryByText('Nichts offen')).toBeNull();
});

it('offers no transfers where the bazaar has none, and waits for sales of the device', () => {
  show({ bankTransfer: false }, true);
  expect(screen.queryByRole('button', { name: 'Datei für die Bank' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Umschläge & Unterschriften' })).toHaveProperty(
    'disabled',
    true
  );
});
