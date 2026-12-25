import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePublicQuery } from '../../../hooks/usePublicQuery';
import { formatDayTime } from '../../../i18n/format';
import { getFunctionName } from '../../../lib/api/functions';
import { PublicEventProductsPage } from './PublicEventProductsPage';

vi.mock('../../../hooks/usePublicQuery', () => ({ usePublicQuery: vi.fn() }));
vi.mock('../../../lib/api/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/api/react')>()),
  useQuery: vi.fn(),
  useMutation: () => vi.fn(),
  useAuthState: () => ({ isLoading: false, isAuthenticated: false }),
}));
vi.mock('../../../components/navigation/BackButton', () => ({ BackButton: () => null }));
vi.mock('../../../components/layout/Footer', () => ({ Footer: () => null }));

const HOUR = 3_600_000;
const NOW = Date.UTC(2027, 2, 10, 9);
const START = NOW + 72 * HOUR;

const item = (title: string, price: number, extra: object = {}) => ({
  _id: title,
  title,
  price,
  images: [],
  productCategory: 'shoes',
  status: 'available',
  ...extra,
});

function open(products: object[], { query = '', event = {} }: { query?: string; event?: object }) {
  vi.mocked(usePublicQuery).mockImplementation(((ref: Parameters<typeof getFunctionName>[0]) => {
    switch (getFunctionName(ref)) {
      case 'events.getPublicEventForViewer':
        return {
          _id: 'event1',
          title: 'Basar',
          description: '',
          location: 'Halle',
          visibility: 'public',
          startDate: START,
          endDate: START + 5 * HOUR,
          features: { publicCatalog: true, reservations: true },
          sellerLogistics: { dropoffStart: START - 2 * HOUR },
          ...event,
        };
      case 'eventProducts.getProductsForEvent':
        return products;
      case 'categories.getAllCategories':
      case 'reservations.getReservedProducts':
        return [];
      default:
        return undefined;
    }
  }) as typeof usePublicQuery);
  return render(
    <MemoryRouter initialEntries={[`/public-events/event1/products${query}`]}>
      <Routes>
        <Route path="/public-events/:eventId/products" element={<PublicEventProductsPage />} />
      </Routes>
    </MemoryRouter>
  );
}

const shown = () =>
  within(document.getElementById('products-start')!)
    .getAllByRole('link')
    .map((link) => link.getAttribute('href')!.split('/').pop());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('prices after the discount (#477)', () => {
  const products = [
    item('Turnschuhe', 14, { discountPercent: 50 }),
    item('Stiefel', 13.5),
    item('Sandalen', 9.99, { discountPercent: 30 }),
  ];

  it('are what the filter compares, to the cent on the card', () => {
    open(products, { query: '?minPrice=13&maxPrice=14' });
    expect(shown()).toEqual(['Stiefel']);
  });

  it('are found by the price on the card', () => {
    // 9.99 € less 30 % is 6.993 €, shown as 6.99 €
    open(products, { query: '?minPrice=6&maxPrice=6,99' });
    expect(shown()).toEqual(['Sandalen']);
  });

  it('decide the order', () => {
    open(products, { query: '?sort=price-asc' });
    expect(shown()).toEqual(['Sandalen', 'Turnschuhe', 'Stiefel']);
  });

  it('decide the order the other way round', () => {
    open(products, { query: '?sort=price-desc' });
    expect(shown()).toEqual(['Stiefel', 'Turnschuhe', 'Sandalen']);
  });
});

describe('an empty catalogue (#463)', () => {
  it('says when items come and that they can be reserved then', () => {
    open([item('Ski', 5, { status: 'announced' })], {});
    const from = formatDayTime(START - 2 * HOUR);
    expect(screen.getByText(new RegExp(`Die Abgabe beginnt am ${from}`))).toBeInTheDocument();
    expect(screen.getByText(/Sobald Artikel da sind, kannst du sie/)).toBeInTheDocument();
    expect(screen.queryByText(/Such dir Artikel aus/)).not.toBeInTheDocument();
  });

  it('promises no reservation when they end before the drop-off', () => {
    open([], {
      event: {
        features: {
          publicCatalog: true,
          reservations: true,
          reservationsEndAt: START - 15 * HOUR,
        },
      },
    });
    expect(screen.getByText(/Die Abgabe beginnt am/)).toBeInTheDocument();
    expect(screen.queryByText(/reservieren/i)).not.toBeInTheDocument();
  });

  it('names what is sold out and what is over', () => {
    const sold = [item('Ski', 5, { status: 'sold', sold: true })];
    const { unmount } = open(sold, {});
    expect(screen.getByText('Gerade ist nichts mehr da')).toBeInTheDocument();
    unmount();
    open([], { event: { startDate: NOW - 5 * HOUR, endDate: NOW - HOUR } });
    expect(screen.getByText('Der Basar ist vorbei')).toBeInTheDocument();
  });

  it('invites to choose once there is something', () => {
    open([item('Ski', 5)], {});
    expect(screen.getByText(/Such dir Artikel aus/)).toBeInTheDocument();
  });
});
