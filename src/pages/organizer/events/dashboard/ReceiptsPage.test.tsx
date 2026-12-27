import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../../i18n';
import { getFunctionName } from '../../../../lib/api/functions';
import { useOptionalQuery, useQuery } from '../../../../lib/api/react';
import type { FunctionReference } from '../../../../lib/api/types';
import { pushHistory } from '../../../../lib/navigation-history';
import { ReceiptsPage } from './ReceiptsPage';

const access = vi.hoisted(() => ({ rights: ['sale'] }));
vi.mock('../../../../lib/api/react', () => ({
  useQuery: vi.fn(),
  useOptionalQuery: vi.fn(),
  useAuthState: () => ({ isLoading: false, isAuthenticated: true }),
}));
vi.mock('../../../../context/UserRoleContext', () => ({
  useUserRole: () => ({ role: 'organizer' }),
}));
vi.mock('../../../../hooks/useEventAccess', () => ({
  useEventAccess: () => ({
    isLoading: false,
    can: (permission: string) => access.rights.includes(permission),
  }),
}));

const ITEM = '0f8fad5b-d9cb-469f-a165-70867728950e';
const LIST = {
  total: 2,
  purchases: 1,
  pageSize: 30,
  receipts: [
    {
      _id: 'r1',
      number: '7F3A-92C1',
      single: false,
      soldAt: 0,
      cashier: 'Lena',
      cashierId: 'k1',
      items: 5,
      cancelled: 1,
      titles: ['Ball', 'Laufrad', 'Puzzle'],
      total: 28.5,
    },
    {
      _id: 'r2',
      number: '11AA-22BB',
      single: false,
      soldAt: 0,
      items: 0,
      cancelled: 1,
      titles: ['Jacke'],
      total: 0,
    },
  ],
};
const RECEIPT = {
  _id: 'r1',
  number: '7F3A-92C1',
  eventTitle: 'Kinderbasar',
  eventPlace: 'Ulm',
  soldAt: 0,
  paymentMethod: 'cash',
  cashier: 'Lena',
  single: false,
  items: [
    { title: 'Laufrad', sellerNumber: 12, amount: 25, directSale: false },
    { title: 'Jacke', sellerNumber: 13, amount: 9, directSale: false, cancelledAt: 1000 },
  ],
  total: 25,
  unbooked: [],
};

let results: Record<string, unknown>;
const lastArgs = (name: string) =>
  vi
    .mocked(useQuery)
    .mock.calls.filter(([fn]) => getFunctionName(fn as FunctionReference<'query'>) === name)
    .at(-1)?.[1];

function Address() {
  const { pathname, search } = useLocation();
  return <output data-testid="address">{`${pathname}${search}`}</output>;
}
const show = (search = '') =>
  render(
    <MemoryRouter initialEntries={[`/events/view/evt1/receipts${search}`]}>
      <Address />
      <Routes>
        <Route path="/events/view/:eventId/receipts" element={<ReceiptsPage />} />
      </Routes>
    </MemoryRouter>
  );

describe('ReceiptsPage (#433)', () => {
  beforeEach(() => {
    sessionStorage.clear();
    access.rights = ['sale'];
    results = { 'receipts.list': LIST, 'receipts.get': RECEIPT };
    vi.mocked(useQuery).mockClear();
    vi.mocked(useQuery).mockImplementation(
      ((fn: FunctionReference<'query'>) => results[getFunctionName(fn)]) as typeof useQuery
    );
  });

  it('lists the purchases with what was undone in them', () => {
    show();
    expect(screen.getByText('1 Einkauf · 1 storniert')).toBeInTheDocument();
    const [first, second] = within(screen.getByTestId('receipts')).getAllByRole('link');
    expect(first).toHaveTextContent('Ball, Laufrad, Puzzle und 3 weitere');
    expect(first.closest('li')).toHaveTextContent('1 storniert');
    expect(first).toHaveAttribute('href', '/events/view/evt1/receipts?receipt=r1');
    expect(second.closest('li')).toHaveTextContent('Storniert');
  });

  it('searches by number, and a scanned label opens the receipt of its item', async () => {
    show('?cashier=u1');
    const field = screen.getByRole('searchbox');
    fireEvent.change(field, { target: { value: '7f3a' } });
    await waitFor(() =>
      expect(lastArgs('receipts.list')).toEqual({
        eventId: 'evt1',
        page: 1,
        search: '7f3a',
        cashierId: 'u1',
      })
    );
    fireEvent.change(field, { target: { value: ITEM } });
    expect(await screen.findByRole('heading', { name: 'Beleg 7F3A-92C1' })).toBeInTheDocument();
    expect(lastArgs('receipts.get')).toEqual({ eventId: 'evt1', productId: ITEM });
  });

  it('does not go back to the list when a receipt was opened right after typing', () => {
    vi.useFakeTimers();
    const address = window.location.href;
    try {
      show();
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: '7f3a' } });
      // The address is the receipt's already, its page still on the way
      window.history.pushState(null, '', '/events/view/evt1/receipts?receipt=r1');
      act(() => vi.advanceTimersByTime(5000));
      expect(screen.getByTestId('address')).toHaveTextContent(/receipts$/);
    } finally {
      window.history.replaceState(null, '', address);
      vi.useRealTimers();
    }
  });

  describe('whose purchases', () => {
    beforeEach(() => {
      vi.mocked(useOptionalQuery).mockReturnValue({
        cashiers: [{ _id: 'k1', name: 'Lena' }],
        sellers: [
          { _id: 's1', name: 'Marlene Vogt', number: 4 },
          { _id: 's2', name: 'Ben Fischer', number: 14 },
        ],
      } as never);
    });

    it('offers cash desks and sellers while typing and filters by the chosen one', () => {
      show();
      const field = screen.getByRole('searchbox');
      fireEvent.change(field, { target: { value: 'len' } });
      const people = within(screen.getByRole('list', { name: 'Vorschläge' }));
      expect(people.getAllByRole('button').map((button) => button.textContent)).toEqual([
        'LenaAlle Einkäufe an dieser Kasse',
        'Nr. 4 · Marlene VogtAlle Einkäufe mit Artikeln dieses Verkäufers',
      ]);
      fireEvent.click(people.getByRole('button', { name: /^Lena/ }));
      expect(screen.getByTestId('address')).toHaveTextContent('/receipts?cashier=k1');
      expect(screen.getByRole('button', { name: /Lena.*Filter entfernen/ })).toBeInTheDocument();
      expect(field).toHaveValue('');
    });

    it('takes a number for the number of a seller', () => {
      show();
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: '4' } });
      expect(screen.queryByRole('button', { name: /^Nr\. 14/ })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /^Nr\. 4/ }));
      expect(lastArgs('receipts.list')).toEqual({ eventId: 'evt1', page: 1, sellerId: 's1' });
    });

    it('filters by the name of the cash desk in the list', () => {
      show();
      fireEvent.click(screen.getByRole('button', { name: 'Lena' }));
      expect(lastArgs('receipts.list')).toEqual({ eventId: 'evt1', page: 1, cashierId: 'k1' });
    });

    it('leads from a receipt to its cash desk and to the items still there', () => {
      results['receipts.get'] = {
        ...RECEIPT,
        cashierId: 'k1',
        items: [
          { ...RECEIPT.items[0], productId: 'p1', sellerId: 's1' },
          // Gone from the bazaar since
          RECEIPT.items[1],
        ],
      };
      show('?receipt=r1');
      const view = within(screen.getByTestId('receipt'));
      expect(view.getByRole('link', { name: 'Lena' })).toHaveAttribute(
        'href',
        '/events/view/evt1/receipts?cashier=k1'
      );
      expect(view.getByRole('link', { name: 'Laufrad' })).toHaveAttribute(
        'href',
        '/products/view/p1'
      );
      expect(view.queryByRole('link', { name: 'Jacke' })).toBeNull();
    });
  });

  it('shows a purchase to the team and prints it without what is internal', () => {
    show('?q=rad&receipt=r1');
    const view = screen.getByTestId('receipt');
    expect(view).toHaveTextContent('Lena');
    expect(view).toHaveTextContent('Nr. 13 · storniert am');
    const paper = screen.getByTestId('receipt-print');
    expect(paper).toHaveTextContent('Laufrad25,00 €');
    expect(paper).not.toHaveTextContent('Lena');
    expect(paper).not.toHaveTextContent('Jacke');
    expect(paper).not.toHaveTextContent('Nr. 12');
  });

  it('leads back to the list with its search, or to the page it was opened from', () => {
    show('?q=rad&receipt=r1');
    fireEvent.click(screen.getByRole('button', { name: 'Zurück' }));
    expect(screen.getByTestId('address')).toHaveTextContent('/events/view/evt1/receipts?q=rad');
    cleanup();

    const items = '/events/view/evt1/products?tab=sold';
    pushHistory(items, 'organizer');
    pushHistory('/events/view/evt1/receipts?item=p1', 'organizer');
    show('?item=p1');
    fireEvent.click(screen.getByRole('button', { name: 'Zurück' }));
    expect(screen.getByTestId('address')).toHaveTextContent(items);
  });

  it('sums up what was taken off the prices on the labels', () => {
    const [first] = RECEIPT.items;
    results['receipts.get'] = {
      ...RECEIPT,
      items: [{ ...first, amount: 22.5, listPrice: 25, discountPercent: 10 }],
      total: 22.5,
    };
    show('?receipt=r1');
    const view = screen.getByTestId('receipt');
    expect(view).toHaveTextContent('Preis laut Etikett25,00 €');
    expect(view).toHaveTextContent('Nachlass−2,50 €');
  });

  it('says so when there is no such receipt here', () => {
    results['receipts.get'] = null;
    show('?receipt=other');
    expect(screen.getByText('Diesen Beleg gibt es bei diesem Basar nicht')).toBeInTheDocument();
  });

  it('asks for nothing without the right to it', () => {
    access.rights = ['intake'];
    show();
    expect(screen.getByText(/sehen nur Helfer mit Rechten/)).toBeInTheDocument();
    expect(useQuery).not.toHaveBeenCalled();
  });
});
