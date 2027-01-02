import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../../../lib/api/functions';
import { useQuery } from '../../../../lib/api/react';
import {
  enqueueSale,
  OFFLINE_FLAG_KEY,
  resetOfflineCheckout,
  type OfflineSale,
} from '../../../../lib/offlineCheckout';
import { CashReconciliationPage } from './CashReconciliationPage';

const client = vi.hoisted(() => ({
  answeredAt: vi.fn(() => new Date('2026-10-24T21:52:00').getTime()),
  onAuthChange: vi.fn(() => () => {}),
}));
const connection = vi.hoisted(() => ({ connected: true }));
vi.mock('../../../../lib/api/react', () => ({
  useQuery: vi.fn(),
  useOptionalQuery: vi.fn(),
  useMutation: vi.fn(() => vi.fn()),
  useConnected: () => connection.connected,
  useApiClient: () => client,
}));
const access = vi.hoisted(() => ({ missing: '' }));
vi.mock('../../../../hooks/useEventAccess', () => ({
  useEventAccess: () => ({ isLoading: false, can: (right: string) => right !== access.missing }),
}));
vi.mock('./components/SaleConflictsCard', () => ({ SaleConflictsCard: () => null }));
vi.mock('../../../../components/payouts/PayoutsCard', () => ({
  PayoutsCard: ({ children, footer }: { children?: ReactNode; footer?: ReactNode }) => (
    <>
      {children}
      {footer}
    </>
  ),
}));
vi.mock('./components/ProofOfOffersCard', () => ({ ProofOfOffersCard: () => null }));

const SUMMARY = {
  vendorsTotalCount: 3,
  vendorsPaidCount: 1,
  totalFeesToCollect: 0,
  totalFeeCapCredits: 0,
  totalCardRevenue: 0,
  cardSalesCount: 0,
  cashInHandSoll: 2015,
  totalDirectSales: 0,
  totalDirectCommission: 0,
  salesCount: 8,
  totalNetRevenue: 2100,
  totalGrossRevenue: 2100,
  totalDiscounts: 0,
  totalPaidOut: 85,
  totalFeesCollected: 0,
  totalPendingPayout: 1800,
  totalCommission: 215,
  totalIntakeFees: 0,
  sellersToCollect: [],
};

/** The bazaar ended an hour ago, its cash as in `summary` */
const answer = (summary: unknown) =>
  vi.mocked(useQuery).mockImplementation(
    ((query: unknown) =>
      ({
        'events.getEventFinancialSummary': summary,
        'events.getEvent': ENDED,
      })[getFunctionName(query) as string]) as typeof useQuery
  );

const ENDED = {
  _id: 'evt1',
  title: 'Herbstbasar',
  startDate: Date.now() - 5 * 3600_000,
  endDate: Date.now() - 3600_000,
};

const sale = (id: string, paid: number, more: Partial<OfflineSale> = {}): OfflineSale =>
  ({
    deskSaleId: id,
    soldAt: Date.now(),
    items: [{ eventProductId: `ep-${id}`, productId: `p-${id}`, title: 'Rad', paid }],
    ...more,
  }) as OfflineSale;

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/events/view/evt1/cash']}>
      <Routes>
        <Route path="/events/view/:eventId/cash" element={<CashReconciliationPage />} />
      </Routes>
    </MemoryRouter>
  );
}

const exportPdf = () => screen.getByRole('button', { name: /PDF/ });

describe('CashReconciliationPage', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(OFFLINE_FLAG_KEY, '1');
    resetOfflineCheckout();
    connection.connected = true;
    access.missing = '';
    answer(SUMMARY);
  });

  it('settles and exports when nothing waits', () => {
    renderPage();
    expect(screen.getByRole('link', { name: /Verkäufer abrechnen/ })).toBeInTheDocument();
    expect(exportPdf()).toBeEnabled();
    expect(screen.queryByText(/noch nicht übertragen/)).not.toBeInTheDocument();
  });

  it('leads only those to settle who may (#481)', () => {
    access.missing = 'payout';
    renderPage();
    expect(
      screen.getByRole('heading', { name: '2.015,00 € sollten in der Kasse sein' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Verkäufer abrechnen/ })).not.toBeInTheDocument();
  });

  it('leads to the receipts, also without the right to the sums', () => {
    renderPage();
    expect(screen.getByRole('link', { name: /Einkäufe & Belege/ })).toHaveAttribute(
      'href',
      '/events/view/evt1/receipts'
    );
    cleanup();
    access.missing = 'cashSummary';
    renderPage();
    expect(screen.getByRole('link', { name: /Einkäufe & Belege/ })).toBeInTheDocument();
  });

  it('keeps money paid by transfer in the cash box (#421)', () => {
    answer({ ...SUMMARY, vendorsPaidCount: 3, totalTransferred: 45 });
    renderPage();
    const row = screen.getByText('Überwiesen (von deinem Konto)').parentElement!;
    expect(row).toHaveTextContent('45,00 €');
    expect(screen.getByText(/Das überwiesene Geld ist noch in der Kasse/)).toBeInTheDocument();
  });

  it('adds what was sold offline on this device to the cash box (#407)', async () => {
    await enqueueSale('evt1', sale('a', 600));
    renderPage();
    expect(
      await screen.findByText('+ 600,00 € bar aus 1 Verkauf, der noch nicht übertragen ist.')
    ).toBeInTheDocument();
    expect(screen.getByText('Zusammen 2.615,00 € in der Kasse')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Verkäufer abrechnen/ })).not.toBeInTheDocument();
    expect(exportPdf()).toBeDisabled();
  });

  it('counts card payments apart and of a direct sale only the commission', async () => {
    await enqueueSale('evt1', sale('a', 600));
    await enqueueSale('evt1', sale('b', 40, { paymentMethod: 'card' }));
    await enqueueSale('evt1', sale('c', 100, { directSale: true }), {}, 10);
    renderPage();
    expect(
      await screen.findByText(/\+ 610,00 € bar aus 3 Verkäufen.*Dazu 40,00 € mit Karte\./)
    ).toBeInTheDocument();
    expect(screen.getByText('Zusammen 2.625,00 € in der Kasse')).toBeInTheDocument();
  });

  it('says from when the sum is without a connection', async () => {
    connection.connected = false;
    renderPage();
    expect(await screen.findByText(/Stand 21:52 Uhr/, {}, { timeout: 3000 })).toBeInTheDocument();
  });
});
