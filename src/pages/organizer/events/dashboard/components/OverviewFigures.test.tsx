import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../../../i18n';
import type { EventOverview, Id } from '../../../../../lib/api/types';
import type { FiguresPhase } from '../../../../../lib/nextSteps';
import type { HelperPermission } from '../../../../../shared/constants';
import { OverviewFigures } from './OverviewFigures';

const connection = vi.hoisted(() => ({ connected: true }));
vi.mock('../../../../../lib/api/react', () => ({
  // The earlier bazaars, for the shortcut to the comparison
  useOptionalQuery: (_: unknown, args: unknown) =>
    args === 'skip' ? undefined : [{ _id: 'earlier' }],
  useConnected: () => connection.connected,
  useApiClient: () => ({
    answeredAt: () => new Date('2026-12-05T10:12:00').getTime(),
    onAuthChange: () => () => {},
  }),
}));

const EVENT = 'evt1' as Id<'events'>;
const OVERVIEW: EventOverview = {
  promoted: true,
  sellers: 12,
  helpers: 2,
  placesTaken: 11,
  places: 40,
  items: {
    total: 100,
    announced: 30,
    available: 45,
    released: 0,
    sold: 20,
    returned: 5,
    donated: 0,
  },
  toSettle: 9,
  settled: 4,
  purchases: 8,
  itemsSold: 20,
  unassignedItems: 0,
  revenue: 234.5,
  openConflicts: 0,
};

function show(
  phase: FiguresPhase,
  {
    helpers = { taken: 3, free: 2, total: 5 },
    rights = ['sale', 'cashSummary'],
    ...overview
  }: Partial<Omit<EventOverview, 'helpers'>> & {
    helpers?: { taken: number; free: number; total: number };
    rights?: HelperPermission[];
  } = {}
) {
  render(
    <MemoryRouter>
      <OverviewFigures
        eventId={EVENT}
        phase={phase}
        overview={{ ...OVERVIEW, ...overview }}
        helpers={helpers}
        can={(permission) => rights.includes(permission)}
      />
    </MemoryRouter>
  );
  return screen
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')?.replace('/events/view/evt1', '')]);
}

describe('the figures of the overview (#431)', () => {
  beforeEach(() => {
    connection.connected = true;
  });

  it('shows places, items and helpers while preparing', () => {
    expect(show('prepare')).toEqual([
      ['11 / 40Plätze belegt', '/sellers'],
      ['100Artikel angemeldet', '/products'],
      ['2Helfer fehlen', '/volunteers'],
    ]);
  });
  it('leaves out limits and plans the bazaar does not have', () => {
    expect(
      show('prepare', {
        placesTaken: undefined,
        places: undefined,
        helpers: { taken: 0, free: 0, total: 0 },
      })
    ).toEqual([
      ['12Verkäufer', '/sellers'],
      ['100Artikel angemeldet', '/products'],
    ]);
  });
  it('shows what is accepted and what is still to come at the intake', () => {
    expect(show('intake').slice(0, 2)).toEqual([
      ['45Angenommen', '/products?tab=available'],
      ['30Fehlen noch', '/products?tab=announced'],
    ]);
  });
  it('names the rejected and returned items in the total (#495)', () => {
    // 100 in all: 30 + 45 + 20 on their way, 3 returned, 2 rejected
    const items = { ...OVERVIEW.items, returned: 3 };
    expect(show('intake', { items })[2][0]).toBe('100Insgesamtdavon 2 abgelehnt, 3 zurückgegeben');
  });
  it('shows revenue, purchases and items during the sale', () => {
    expect(show('sale')).toEqual([
      ['234,50 €Umsatz', '/cash'],
      ['8Einkäufe', '/receipts'],
      ['20Artikel verkauft', '/products?tab=sold'],
    ]);
  });
  it('names single items from before purchases were recorded', () => {
    expect(show('sale', { unassignedItems: 3 })[1][0]).toBe('8Einkäufe+ 3 einzelne Artikel');
  });
  it('shows no revenue without the right to it and links to a list the viewer may see', () => {
    expect(show('sale', { revenue: undefined, rights: ['intake'] })).toEqual([
      ['8Einkäufe', '/products?tab=sold'],
      ['20Artikel verkauft', '/products?tab=sold'],
    ]);
  });
  it('shows what is left to return and to settle at the end', () => {
    expect(show('wrapUp').slice(0, 2)).toEqual([
      ['45Artikel zur Rückgabe', '/sellers?filter=return'],
      ['5Offene Verkäufer', '/sellers?filter=payout'],
    ]);
  });
  it('counts who gets a transfer apart: nobody pays them at the table', () => {
    expect(show('wrapUp', { toTransfer: 2 })[1]).toEqual([
      '3Offene Verkäufer+ 2 per Überweisung',
      '/sellers?filter=payout',
    ]);
    cleanup();
    expect(show('wrapUp', { toTransfer: 5 })[1][1]).toBe('/sellers?filter=transfer');
  });
  it('marks figures as provisional while bookings are missing', () => {
    show('sale', { openConflicts: 2 });
    expect(screen.getByText('Diese Zahlen sind vorläufig')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ansehen' })).toHaveAttribute(
      'href',
      '/events/view/evt1/cash'
    );
  });
  it('says how old the figures are without a connection', () => {
    connection.connected = false;
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    show('sale');
    expect(screen.getByText('Ohne Verbindung: Stand 5.12.26, 10:12.')).toBeInTheDocument();
  });
});
