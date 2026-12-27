import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { Id, Payout, PayoutOverview } from '../../lib/api/types';
import { saveFile } from '../../lib/saveFile';
import { TransferDialog } from './TransferDialog';

vi.mock('../../lib/api/react', () => ({
  useMutation: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../../lib/saveFile', () => ({ saveFile: vi.fn(), savePdf: vi.fn() }));

const EVENT = 'evt1' as Id<'events'>;
const DAY = 86_400_000;
const calls: Record<string, ReturnType<typeof vi.fn>> = {};
const onOpenChange = vi.fn();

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

function show(rest: Partial<PayoutOverview> = {}) {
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
  render(
    <MemoryRouter>
      <TransferDialog eventId={EVENT} overview={overview} open onOpenChange={onOpenChange} />
    </MemoryRouter>
  );
}
const dialog = () => within(screen.getByRole('dialog'));
const figures = () => screen.getByTestId('payout-figures').textContent;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useMutation).mockImplementation(((fn: never) => {
    const name = getFunctionName(fn);
    return (calls[name] ??= vi.fn());
  }) as never);
});

describe('file for the bank (#421)', () => {
  it('previews who is in it and keeps the others apart', () => {
    show();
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
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(toast.success).toHaveBeenCalledOnce();
    expect(vi.mocked(saveFile).mock.calls[0][1]).toBe('Ueberweisungen-Kinderbasar-BP1.xml');
  });

  it('takes the stored account', () => {
    show({ payer: { holder: 'Elternkreis', iban: 'DE•• •••• 2051' } });
    expect(screen.queryByLabelText('IBAN')).toBeNull();
    expect(screen.getByText('DE•• •••• 2051')).toBeTruthy();
  });

  it('says when a payout is no longer what the file says', () => {
    show({
      payouts: [payout(2, { group: 'transfer', inFile: true, amount: 54, exportedAmount: 45 })],
    });
    expect(screen.getByText('Nr. 2: 45,00 € in der Datei, jetzt 54,00 €')).toBeTruthy();
  });

  it('is there only after the bazaar', () => {
    show({ endDate: Date.now() + DAY });
    expect(screen.getByRole('button', { name: 'Datei herunterladen' })).toHaveProperty(
      'disabled',
      true
    );
  });
});
