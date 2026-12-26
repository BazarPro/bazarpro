import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
    expect(screen.getByText('Annahmegebühr (4 × 3,00 €)')).toBeTruthy();
    expect(screen.getByText('−12,00 €')).toBeTruthy();
    expect(screen.getByText('Auszahlung')).toBeTruthy();
    expect(screen.getByText('33,00 €')).toBeTruthy();
  });

  it('is paid by the seller when the sales do not cover it', () => {
    renderOpen(-7);
    expect(screen.getByText('Annahmegebühr kassieren')).toBeTruthy();
    expect(screen.getByText('Erika Muster zahlt')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Abrechnung abschließen/ }));
    expect(screen.getByText('7,00 € Annahmegebühr von Erika Muster erhalten')).toBeTruthy();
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
        itemsToReturn={settlement === 'itemsLeft' ? [{ _id: 'p1', title: 'Helm' }] : []}
        soldCount={0}
        returnedCount={0}
        notHandedInCount={0}
        isSubmitting={false}
        onSettle={vi.fn()}
        onUndo={vi.fn()}
      />
    );
  const finish = () => screen.queryByRole('button', { name: /Abrechnung abschließen/ });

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

  it('warns that the items are still on sale', () => {
    const settlement = (runningUntil?: number) => (
      <VendorSettlement
        {...base}
        vendor={makeVendor(20, false)}
        itemsToReturn={[{ _id: 'p1', title: 'Helm' }]}
        onUndo={vi.fn()}
        runningUntil={runningUntil}
      />
    );
    const { rerender } = render(settlement());
    const open = () =>
      fireEvent.click(screen.getByRole('button', { name: /Abrechnung abschließen/ }));
    open();
    expect(screen.queryByText(/Der Basar läuft/)).toBeNull();
    rerender(settlement(Date.now() + 3_600_000));
    expect(screen.getByText(/Der Basar läuft/)).toBeTruthy();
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
  const show = (paid: boolean) =>
    render(
      <VendorSettlement
        vendor={{ ...makeVendor(45, paid), paidByTransfer: paid }}
        payoutMethod="transfer"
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

  it('says transferred instead of paid out, and when to settle', () => {
    show(false);
    expect(screen.getByText('Geld überweisen')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Abrechnung abschließen/ }));
    expect(screen.getByText('45,00 € überwiesen')).toBeTruthy();
    expect(screen.getByText(/erst ab, wenn die Überweisung raus ist/)).toBeTruthy();
  });

  it('asks whether the money came back before taking it back', () => {
    show(true);
    fireEvent.click(screen.getByRole('button', { name: 'Abrechnung zurücknehmen' }));
    expect(confirmButton()).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByLabelText(/nicht überwiesen oder sind zurück/));
    expect(confirmButton()).toHaveProperty('disabled', false);
  });
});

describe('VendorSettlement: donations (#423)', () => {
  it('keeps the released items apart and settles with them', async () => {
    const onSettle = vi.fn().mockResolvedValue(undefined);
    render(
      <VendorSettlement
        vendor={makeVendor(20, false)}
        commissionPercent={10}
        itemsToReturn={[
          { _id: 'p1', title: 'Helm' },
          { _id: 'p2', title: 'Mantel', donationReleased: true },
        ]}
        soldCount={1}
        returnedCount={0}
        notHandedInCount={0}
        isSubmitting={false}
        onSettle={onSettle}
        onUndo={vi.fn()}
      />
    );
    const donations = screen.getByTestId('settle-donations');
    expect(donations).toHaveTextContent('Mantel');
    expect(donations).not.toHaveTextContent('Helm');
    fireEvent.click(screen.getByRole('button', { name: /Abrechnung abschließen/ }));
    expect(screen.getByText('Ein Artikel gespendet')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Erledigt, abschließen' }));
    await waitFor(() => expect(onSettle).toHaveBeenCalledWith(['p2']));
  });
});
