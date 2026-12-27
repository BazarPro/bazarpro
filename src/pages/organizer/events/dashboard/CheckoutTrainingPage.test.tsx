import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../../../lib/api/functions';
import { useQuery } from '../../../../lib/api/react';
import type { FunctionReference } from '../../../../lib/api/types';
import { labelUrl } from '../../../../lib/qrCode';
import { TRAINING_ITEMS } from '../../../../lib/trainingLabels';
import { CheckoutTrainingPage } from './CheckoutTrainingPage';

/** Every way out of the page: a training run may use none of them */
const out = vi.hoisted(() => ({
  mutation: vi.fn(),
  client: vi.fn(),
  enqueue: vi.fn(),
  offline: vi.fn(),
  sumUp: vi.fn(),
  solo: vi.fn(),
  labels: vi.fn(async () => {}),
}));
vi.mock('../../../../context/UserRoleContext', () => ({ useUserRole: () => ({ role: null }) }));
vi.mock('../../../../lib/api/react', () => ({
  useAuthState: () => ({ isLoading: false, isAuthenticated: true }),
  useQuery: vi.fn(),
  useIsFromDevice: vi.fn(() => false),
  useConnected: () => true,
  useMutation: () => out.mutation,
  useApiClient: () => ({ query: out.client, mutation: out.client }),
}));
vi.mock('../../../../lib/offlineCheckout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/offlineCheckout')>()),
  enqueueSale: out.enqueue,
  useOfflineCheckout: out.offline,
}));
vi.mock('../../../../native/sumup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../native/sumup')>()),
  useSumUp: out.sumUp,
}));
vi.mock('../../../../lib/sumupSolo', () => ({ useSumUpSolo: out.solo }));
vi.mock('../../../../lib/trainingLabelsPdf', () => ({ downloadTrainingLabels: out.labels }));
const permissions = vi.hoisted(() => ({ sale: true }));
vi.mock('../../../../hooks/useEventAccess', () => ({
  useEventAccess: () => ({ isLoading: false, can: () => permissions.sale }),
}));

const CART = 'bazarpro:checkout:cart:evt1';
const REAL = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
let event: object;

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/events/view/evt1/checkout/training']}>
      <Routes>
        <Route path="/events/view/:eventId/checkout/training" element={<CheckoutTrainingPage />} />
        <Route path="/events/view/:eventId/checkout" element={<p>real desk</p>} />
      </Routes>
    </MemoryRouter>
  );
}
const type = (code: string) => {
  fireEvent.change(screen.getByLabelText('Artikel-Code'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
};
const start = () => fireEvent.click(screen.getByRole('button', { name: 'Übung starten' }));
const complete = () => {
  fireEvent.click(screen.getByRole('checkbox', { name: /erhalten/ }));
  fireEvent.click(screen.getByRole('button', { name: /Verkauf abschließen/ }));
};

describe('CheckoutTrainingPage (#442)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permissions.sale = true;
    localStorage.clear();
    sessionStorage.clear();
    window.scrollTo = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    // Cards, proofs and all: a run takes over only how the money is taken
    event = {
      title: 'Kinderbasar',
      commission: 10,
      features: { cardPayments: true, purchaseProofs: { mode: 'all', categories: [] } },
    };
    vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) =>
      args !== 'skip' && getFunctionName(query as FunctionReference<'query'>) === 'events.getEvent'
        ? event
        : undefined) as typeof useQuery);
  });

  it('goes through two items, a double scan, a removed item and the change, without a trace', async () => {
    const cart = JSON.stringify([{ productId: REAL, choice: 'list', negotiatedInput: '' }]);
    localStorage.setItem(CART, cart);
    sessionStorage.setItem('bazarpro.checkout.given.evt1', '50');
    const before = { ...localStorage };
    renderPage();
    start();

    // An empty cart of its own, marked as practice
    expect(screen.queryByTestId('checkout-line')).not.toBeInTheDocument();
    expect(screen.getByText(/Übung · Schritt 1 von 4/)).toBeInTheDocument();
    // Real reservations stay out of it (#430)
    expect(screen.queryByRole('button', { name: /Reservierung/ })).not.toBeInTheDocument();
    type(labelUrl(TRAINING_ITEMS[0].id));
    type('test2');
    expect(screen.getByText('11,50 € erhalten')).toBeInTheDocument();
    expect(screen.getByLabelText('Gegeben')).toHaveValue('');
    expect(screen.getByText(/Schritt 2 von 4/)).toBeInTheDocument();

    type('TEST2');
    expect(screen.getByText('„Bilderbuch“ liegt schon im Warenkorb.')).toBeInTheDocument();
    expect(screen.getByText(/Schritt 3 von 4/)).toBeInTheDocument();

    const book = screen.getAllByTestId('checkout-line')[0];
    fireEvent.click(within(book).getByRole('button', { name: 'Aus dem Warenkorb' }));
    expect(screen.getByText(/Schritt 4 von 4/)).toBeInTheDocument();
    // No card, no receipt, no proofs, no way to a page of the item
    expect(screen.queryByRole('radio', { name: 'Karte' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Beleg per E-Mail/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Kinderjacke/ })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Gegeben'), { target: { value: '10' } });
    complete();

    const title = await screen.findByRole('heading', { name: 'Geschafft, die Kasse sitzt' });
    expect(title).toHaveFocus();
    expect(screen.getByText('Rückgeld').nextSibling).toHaveTextContent('2,00 €');
    expect(screen.getByText('Nichts davon wurde gebucht.')).toBeInTheDocument();

    expect({ ...localStorage }).toEqual(before);
    expect(sessionStorage.getItem('bazarpro.checkout.given.evt1')).toBe('50');
    for (const way of [out.mutation, out.client, out.enqueue, out.offline, out.sumUp, out.solo]) {
      expect(way).not.toHaveBeenCalled();
    }

    // Again from the start
    fireEvent.click(screen.getByRole('button', { name: 'Noch einmal üben' }));
    expect(screen.getByText(/Schritt 1 von 4/)).toBeInTheDocument();
    expect(screen.queryByTestId('checkout-line')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Übung beenden' }));
    expect(screen.getByText('real desk')).toBeInTheDocument();
    expect({ ...localStorage }).toEqual(before);
  });

  it('refuses real labels', () => {
    renderPage();
    start();
    type(labelUrl(REAL));
    expect(
      screen.getByText('Das ist ein echtes Etikett. In der Übung gelten nur die Testetiketten.')
    ).toBeInTheDocument();
    expect(screen.queryByTestId('checkout-line')).not.toBeInTheDocument();
  });

  it('says what was left out', async () => {
    renderPage();
    start();
    type('TEST1');
    complete();
    await screen.findByRole('heading', { name: /ein paar Schritte fehlen noch/ });
    expect(screen.getAllByText(/\(noch offen\)/)).toHaveLength(4);
  });

  it('takes the commission where the bazaar does', async () => {
    event = { title: 'Radmarkt', commission: 10, features: { directSale: true } };
    renderPage();
    start();
    type('TEST1');
    fireEvent.change(screen.getByLabelText('Gegeben'), { target: { value: '1' } });
    expect(screen.getByText('0,80 € Provision erhalten')).toBeInTheDocument();
    complete();
    expect((await screen.findByText('Provision')).nextSibling).toHaveTextContent('0,80 €');
  });

  it('prints the labels on the sheet of the bazaar', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Testetiketten drucken' }));
    await waitFor(() =>
      expect(out.labels).toHaveBeenCalledWith(
        [
          expect.objectContaining({ title: 'ÜBUNG TEST1 Kinderjacke', price: 8 }),
          expect.objectContaining({ title: 'ÜBUNG TEST2 Bilderbuch', price: 3.5 }),
        ],
        'standard',
        'BazarPro-Testetiketten.pdf'
      )
    );
  });

  it('is closed to helpers who may not sell', () => {
    permissions.sale = false;
    renderPage();
    expect(screen.queryByRole('button', { name: 'Übung starten' })).not.toBeInTheDocument();
  });
});
