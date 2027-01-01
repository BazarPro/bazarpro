import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { VendorWithCalculations } from '../../../../../lib/api/types';
import { VendorSettlement } from './VendorSettlement';

const NO_FEE = { perItem: 0, items: 0, total: 0 };

function makeVendor(payout: number, paid: boolean, intakeFee = NO_FEE) {
  return {
    _id: 'u1',
    _creationTime: 0,
    name: 'Erika Muster',
    totalRevenue: payout,
    commission: 0,
    payout,
    intakeFee,
    paid,
    settlement: paid ? 'settled' : 'due',
    grossRevenue: payout,
    totalDiscount: 0,
    isHelper: false,
  } as unknown as VendorWithCalculations;
}

function renderPaid(payout: number) {
  const onUndo = vi.fn().mockResolvedValue(undefined);
  const vendor = makeVendor(payout, true);
  render(
    <VendorSettlement
      vendor={vendor}
      commissionPercent={10}
      itemsToReturn={[]}
      soldCount={1}
      returnedCount={0}
      notHandedInCount={0}
      isSubmitting={false}
      onSettle={vi.fn()}
      onUndo={onUndo}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Abrechnung zurücknehmen' }));
  return { onUndo };
}

const confirmButton = () => screen.getByRole('button', { name: 'Ja, Abrechnung zurücknehmen' });

describe('VendorSettlement: taking the payout back', () => {
  it('asks to take the money back from the seller first', async () => {
    const { onUndo } = renderPaid(45);
    expect(screen.getByText(/ausgezahlten 45,00 € von Erika Muster wieder entgegen/)).toBeTruthy();
    expect(confirmButton()).toHaveProperty('disabled', true);

    fireEvent.click(screen.getByLabelText(/45,00 € von Erika Muster zurückerhalten/));
    fireEvent.click(confirmButton());
    await waitFor(() => expect(onUndo).toHaveBeenCalledOnce());
  });

  it('needs no money check when nothing was paid out', async () => {
    const { onUndo } = renderPaid(0);
    fireEvent.click(confirmButton());
    await waitFor(() => expect(onUndo).toHaveBeenCalledOnce());
  });
});

describe('VendorSettlement: intake fee', () => {
  const fee = { perItem: 3, items: 4, total: 12 };
  const renderOpen = (payout: number) =>
    render(
      <VendorSettlement
        vendor={{ ...makeVendor(payout, false, fee), totalRevenue: payout + 12 }}
        commissionPercent={10}
        itemsToReturn={[]}
        soldCount={1}
        returnedCount={3}
        notHandedInCount={0}
        isSubmitting={false}
        onSettle={vi.fn()}
        onUndo={vi.fn()}
      />
    );

  it('is kept from the payout', () => {
    renderOpen(33);
    expect(screen.getByText('Artikelgebühr (4 × 3,00 €)')).toBeTruthy();
    expect(screen.getByText('−12,00 €')).toBeTruthy();
    expect(within(screen.getByTestId('settle-amount')).getAllByText('33,00 €')).not.toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Ja, 33,00 € ausgezahlt' })).toBeTruthy();
  });

  it('is paid by the seller when the sales do not cover it', () => {
    renderOpen(-7);
    expect(screen.getByText('Artikelgebühr kassieren')).toBeTruthy();
    expect(screen.getByText('Erika Muster zahlt')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ja, 7,00 € kassiert' })).toBeTruthy();
  });

  it('taking back a settlement where the seller paid returns the money', () => {
    render(
      <VendorSettlement
        vendor={makeVendor(-7, true, fee)}
        commissionPercent={10}
        itemsToReturn={[]}
        soldCount={0}
        returnedCount={4}
        notHandedInCount={0}
        isSubmitting={false}
        onSettle={vi.fn()}
        onUndo={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Abrechnung zurücknehmen' }));
    expect(screen.getByText(/erhaltenen 7,00 € an Erika Muster zurück/)).toBeTruthy();
    expect(confirmButton()).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByLabelText('7,00 € an Erika Muster zurückgegeben'));
    expect(confirmButton()).toHaveProperty('disabled', false);
  });
});

describe('VendorSettlement: the commission', () => {
  it('names the least commission, with the group of the seller (#362)', () => {
    const settlement = (vendor: object) => (
      <VendorSettlement
        vendor={{ ...makeVendor(45, false), ...vendor }}
        commissionPercent={10}
        itemsToReturn={[]}
        soldCount={1}
        returnedCount={0}
        notHandedInCount={0}
        isSubmitting={false}
        onSettle={vi.fn()}
        onUndo={vi.fn()}
      />
    );
    const { rerender } = render(settlement({ minCommission: 0.5 }));
    expect(screen.getByText('Provision (10 %, mind. 0,50 € pro Artikel)')).toBeTruthy();
    rerender(settlement({ minCommission: 0.5, feeGroup: { id: 'm', label: 'Mitglieder' } }));
    expect(screen.getByText('Provision (10 %, mind. 0,50 € pro Artikel, Mitglieder)')).toBeTruthy();
    rerender(settlement({}));
    expect(screen.getByText('Provision (10 %)')).toBeTruthy();
  });
});

describe('VendorSettlement: nothing to settle (#330)', () => {
  const renderState = (settlement: VendorWithCalculations['settlement']) =>
    render(
      <VendorSettlement
        vendor={{ ...makeVendor(0, false), settlement }}
        commissionPercent={10}
        itemsToReturn={settlement === 'itemsLeft' ? [{ _id: 'p1', title: 'Helm', price: 5 }] : []}
        soldCount={0}
        returnedCount={0}
        notHandedInCount={0}
        isSubmitting={false}
        onSettle={vi.fn()}
        onUndo={vi.fn()}
      />
    );
  const finish = () => screen.queryByRole('button', { name: 'Alles zurückgegeben' });

  it('cannot settle a seller who never handed anything in', () => {
    renderState('nothingHandedIn');
    expect(screen.getByText(/Erika Muster hat nichts abgegeben/)).toBeTruthy();
    expect(finish()).toBeNull();
  });

  it('says so when everything went back without a sale', () => {
    renderState('clear');
    expect(screen.getByText('Nichts abzurechnen')).toBeTruthy();
    expect(finish()).toBeNull();
  });

  it('still gives unsold items back in one step', () => {
    renderState('itemsLeft');
    expect(screen.getByText('Helm')).toBeTruthy();
    expect(finish()).toBeTruthy();
  });
});

describe('VendorSettlement: while the bazaar runs, and back again (#411)', () => {
  const base = {
    commissionPercent: 10,
    soldCount: 1,
    returnedCount: 2,
    notHandedInCount: 0,
    isSubmitting: false,
    onSettle: vi.fn(),
  };

  it('settles with one tap, but asks while the items are still on sale', async () => {
    const onSettle = vi.fn().mockResolvedValue(undefined);
    const settlement = (runningUntil?: number) => (
      <VendorSettlement
        {...base}
        vendor={makeVendor(20, false)}
        itemsToReturn={[{ _id: 'p1', title: 'Helm', price: 5 }]}
        onSettle={onSettle}
        onUndo={vi.fn()}
        runningUntil={runningUntil}
      />
    );
    const { rerender } = render(settlement(Date.now() + 3_600_000));
    fireEvent.click(screen.getByRole('button', { name: 'Ja, 20,00 € ausgezahlt' }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText(/Der Basar läuft/)).toBeTruthy();
    expect(onSettle).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    rerender(settlement());
    fireEvent.click(screen.getByRole('button', { name: 'Ja, 20,00 € ausgezahlt' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(onSettle).toHaveBeenCalledOnce());
  });

  it.each([true, false])(
    'puts the returned items on sale again when wanted: %s',
    async (wanted) => {
      const onUndo = vi.fn().mockResolvedValue(undefined);
      render(
        <VendorSettlement
          {...base}
          vendor={makeVendor(0, true)}
          itemsToReturn={[]}
          onUndo={onUndo}
          restorableCount={2}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: 'Abrechnung zurücknehmen' }));
      const toggle = screen.getByLabelText(/wieder in den Verkauf/);
      expect(toggle).toHaveAttribute('aria-checked', 'true');
      if (!wanted) fireEvent.click(toggle);
      fireEvent.click(confirmButton());
      await waitFor(() => expect(onUndo).toHaveBeenCalledWith(wanted));
    }
  );
});

describe('VendorSettlement: bank transfer (#421)', () => {
  const show = (paid: boolean, more: Partial<VendorWithCalculations> = {}, props = {}) =>
    render(
      <VendorSettlement
        vendor={{
          ...makeVendor(45, paid),
          payoutMethod: 'transfer',
          paidByTransfer: paid,
          ...more,
        }}
        commissionPercent={10}
        itemsToReturn={[]}
        soldCount={1}
        returnedCount={0}
        notHandedInCount={0}
        isSubmitting={false}
        onSettle={vi.fn()}
        onUndo={vi.fn()}
        transfersPath="/transfers"
        {...props}
      />,
      { wrapper: MemoryRouter }
    );

  it('says not to pay in cash, and settles only what was transferred by hand', async () => {
    const onTransferred = vi.fn().mockResolvedValue(undefined);
    show(false, {}, { onTransferred });
    expect(screen.getByText('Geht per Überweisung raus')).toBeTruthy();
    expect(screen.getByText('Nicht bar auszahlen')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /€ ausgezahlt/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Schon selbst überwiesen?' }));
    expect(screen.getByText('45,00 € an Erika Muster überwiesen?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ja, ist überwiesen' }));
    await waitFor(() => expect(onTransferred).toHaveBeenCalledOnce());
  });

  it('leads to the file while the money is on its way, whatever was chosen since', () => {
    const pendingTransfer = { exportedAt: 0, amount: 45, fileId: 'f1' };
    show(false, { payoutMethod: 'cash', pendingTransfer } as never, { onTransferred: vi.fn() });
    expect(screen.getByText('Überweisung ist unterwegs')).toBeTruthy();
    expect(screen.getByText(/45,00 € stehen in der Datei/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Datei verbuchen' })).toHaveProperty(
      'pathname',
      '/transfers'
    );
    expect(screen.queryByRole('button', { name: 'Schon selbst überwiesen?' })).toBeNull();
  });

  it('gives the items back without touching the money', async () => {
    const onReturn = vi.fn().mockResolvedValue(undefined);
    show(
      false,
      {},
      {
        onReturn,
        itemsToReturn: [
          { _id: 'p1', title: 'Helm', price: 5 },
          { _id: 'p2', title: 'Mantel', price: 8, donationReleased: true },
        ],
      }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Alle 2 Artikel zurückgegeben' }));
    await waitFor(() => expect(onReturn).toHaveBeenCalledWith(['p2']));
  });

  it('asks whether the money came back before taking it back', () => {
    show(true);
    fireEvent.click(screen.getByRole('button', { name: 'Abrechnung zurücknehmen' }));
    expect(confirmButton()).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByLabelText(/nicht überwiesen oder sind zurück/));
    expect(confirmButton()).toHaveProperty('disabled', false);
  });
});

describe('VendorSettlement: what does not go back (#423)', () => {
  const items = [
    { _id: 'p1', title: 'Helm', price: 5 },
    { _id: 'p2', title: 'Mantel', price: 8, donationReleased: true },
    { _id: 'p3', title: 'Schal', price: 2 },
    { _id: 'p4', title: 'Roller', price: 9, missing: true },
  ];
  const show = (takesDonations: boolean) => {
    const onSettle = vi.fn().mockResolvedValue(undefined);
    render(
      <VendorSettlement
        vendor={makeVendor(20, false)}
        commissionPercent={10}
        itemsToReturn={takesDonations ? items : [items[0], items[2]]}
        takesDonations={takesDonations}
        soldCount={1}
        returnedCount={0}
        notHandedInCount={0}
        isSubmitting={false}
        onSettle={onSettle}
        onUndo={vi.fn()}
      />
    );
    return onSettle;
  };
  const reasons = (title: string) =>
    within(screen.getByRole('group', { name: `Warum geht „${title}“ nicht zurück?` }));
  const settle = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Ja, 20,00 € ausgezahlt' }));

  it('books what was left here, cannot be found or turned up again', async () => {
    const onSettle = show(true);
    // Released before: stays as a donation unless the seller wants it back
    expect(screen.getByRole('checkbox', { name: 'Mantel' })).not.toBeChecked();
    expect(reasons('Mantel').getByRole('button', { name: 'Bleibt als Spende' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Schal' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Helm' }));
    fireEvent.click(reasons('Helm').getByRole('button', { name: 'Nicht auffindbar' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Roller' }));
    settle();
    await waitFor(() =>
      expect(onSettle).toHaveBeenCalledWith({
        donated: ['p2'],
        left: ['p3'],
        missing: ['p1'],
        found: ['p4'],
      })
    );
  });

  it('asks for no donation where the bazaar takes none', async () => {
    const onSettle = show(false);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Helm' }));
    expect(screen.queryByRole('button', { name: 'Bleibt als Spende' })).toBeNull();
    settle();
    await waitFor(() =>
      expect(onSettle).toHaveBeenCalledWith({ donated: [], left: [], missing: ['p1'], found: [] })
    );
  });
});
