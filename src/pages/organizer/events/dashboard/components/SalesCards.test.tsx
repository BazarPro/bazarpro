import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../../../i18n';
import { getFunctionName } from '../../../../../lib/api/functions';
import { useQuery } from '../../../../../lib/api/react';
import type { FunctionReference, Id, SalesComparison } from '../../../../../lib/api/types';
import { CashiersCard } from './CashiersCard';
import { ComparisonCard } from './ComparisonCard';

vi.mock('../../../../../lib/api/react', () => ({
  useQuery: vi.fn(),
  useConnected: () => true,
  useApiClient: () => ({ answeredAt: () => undefined, onAuthChange: () => () => {} }),
}));

const EVENT = 'evt1' as Id<'events'>;
const HOUR = 3_600_000;

function answer(results: Record<string, unknown>) {
  vi.mocked(useQuery).mockImplementation(((fn: FunctionReference<'query'>, args: unknown) =>
    args === 'skip' ? undefined : results[getFunctionName(fn)]) as typeof useQuery);
}
const show = (card: React.ReactNode) => render(<MemoryRouter>{card}</MemoryRouter>);

describe('takings per cashier (#441)', () => {
  const lena = {
    userId: 'lena',
    name: 'Lena',
    deleted: false,
    purchases: 3,
    items: 7,
    unassignedItems: 0,
    cash: 40,
    card: 12.5,
    lastBookingAt: new Date('2026-12-05T10:12:00').getTime(),
  };

  it('lists each cashier, what cannot be assigned, and the total', () => {
    answer({
      'insights.getCashiers': {
        cashiers: [lena],
        unassigned: { purchases: 0, items: 2, unassignedItems: 2, cash: 5, card: 0 },
        totalCash: 45,
        totalCard: 12.5,
        openConflicts: 0,
      },
    });
    show(<CashiersCard eventId={EVENT} />);
    const [first, unknown] = screen.getAllByRole('link');
    expect(first).toHaveTextContent('Lena3 Einkäufe · letzte Buchung 5.12.26, 10:12');
    expect(first).toHaveTextContent('52,50 €');
    expect(first).toHaveAttribute('href', '/events/view/evt1/receipts?cashier=lena');
    expect(unknown).toHaveTextContent('Ohne Namen gebucht2 Artikel');
    expect(unknown).toHaveAttribute('href', '/events/view/evt1/receipts?unassigned=1');
    expect(screen.getByText('57,50 €')).toBeInTheDocument();
    expect(screen.queryByTestId('provisional')).not.toBeInTheDocument();
  });

  it('tells an account without a name from a deleted one', () => {
    answer({
      'insights.getCashiers': {
        cashiers: [
          { ...lena, name: undefined },
          { ...lena, userId: 'gone', name: undefined, deleted: true },
        ],
        totalCash: 80,
        totalCard: 25,
        openConflicts: 0,
      },
    });
    show(<CashiersCard eventId={EVENT} />);
    const [unnamed, gone] = screen.getAllByRole('link');
    expect(unnamed).toHaveTextContent('Ohne Namen');
    expect(gone).toHaveTextContent('Gelöschtes Konto');
  });

  it('marks the sums as provisional while bookings are open', () => {
    answer({
      'insights.getCashiers': {
        cashiers: [lena],
        totalCash: 40,
        totalCard: 12.5,
        openConflicts: 1,
      },
    });
    show(<CashiersCard eventId={EVENT} />);
    expect(screen.getByTestId('provisional')).toHaveTextContent('Vorläufig');
  });
});

describe('comparison with an earlier bazaar (#448)', () => {
  const start = Date.now() - 2 * HOUR;
  const totals = { revenue: 150, items: 30, purchases: 10, unassignedItems: 0 };
  const comparison: SalesComparison = {
    asOf: start + 2 * HOUR,
    current: {
      title: 'Heute',
      startDate: start,
      endDate: start + 5 * HOUR,
      until: start + 2 * HOUR,
      sales: totals,
    },
    earlier: {
      title: 'Frühjahr',
      startDate: HOUR,
      endDate: 6 * HOUR,
      until: 3 * HOUR,
      sales: { revenue: 100, items: 0, purchases: 10, unassignedItems: 0 },
    },
    earlierFinal: { revenue: 400, items: 80, purchases: 30, unassignedItems: 0 },
    openConflicts: 0,
  };
  const earlierEvents = [
    { _id: 'spring', title: 'Frühjahr', startDate: HOUR },
    { _id: 'autumn', title: 'Herbst', startDate: 0 },
  ];

  beforeEach(() =>
    answer({ 'insights.getEarlierEvents': earlierEvents, 'insights.compare': comparison })
  );

  it('compares the same time after the start, without a percentage of nothing', () => {
    show(<ComparisonCard eventId={EVENT} startDate={start} />);
    expect(screen.getByText(/^Beide bis 2 Stunden nach Verkaufsbeginn/)).toBeInTheDocument();
    expect(screen.getByTestId('compare-revenue')).toHaveTextContent('50 % mehr');
    expect(screen.getByTestId('compare-purchases')).toHaveTextContent('gleich viel');
    expect(screen.getByTestId('compare-items')).not.toHaveTextContent('%');
    expect(screen.getByText(/^Am Ende waren es damals 400,00 €/)).toBeInTheDocument();
  });

  it('does not compare purchases that are not known', () => {
    answer({
      'insights.getEarlierEvents': earlierEvents,
      'insights.compare': {
        ...comparison,
        earlier: {
          ...comparison.earlier,
          sales: { ...totals, purchases: 0, unassignedItems: 30 },
        },
      },
    });
    show(<ComparisonCard eventId={EVENT} startDate={start} />);
    const purchases = within(screen.getByTestId('compare-purchases'));
    expect(purchases.getByText('unbekannt')).toBeInTheDocument();
    expect(purchases.queryByText(/%/)).not.toBeInTheDocument();
  });

  it('asks for the bazaar chosen', () => {
    show(<ComparisonCard eventId={EVENT} startDate={start} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Früherer Basar' }), {
      target: { value: 'autumn' },
    });
    expect(vi.mocked(useQuery).mock.lastCall?.[1]).toMatchObject({ earlierEventId: 'autumn' });
  });

  it('is not there before the start or without an earlier bazaar', () => {
    const { container, unmount } = show(
      <ComparisonCard eventId={EVENT} startDate={Date.now() + HOUR} />
    );
    expect(container).toBeEmptyDOMElement();
    unmount();
    answer({ 'insights.getEarlierEvents': [] });
    expect(
      show(<ComparisonCard eventId={EVENT} startDate={start} />).container
    ).toBeEmptyDOMElement();
  });
});
