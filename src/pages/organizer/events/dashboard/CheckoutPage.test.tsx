import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useConnected, useIsFromDevice, useMutation, useQuery } from '../../../../lib/api/react';
import { type FunctionReference } from '../../../../lib/api/types';
import { getFunctionName } from '../../../../lib/api/functions';
import { ApiError } from '../../../../lib/api/client';
import { productIdFromCode } from '../../../../lib/checkout';
import { labelUrl } from '../../../../lib/qrCode';
import { TRAINING_ITEMS } from '../../../../lib/trainingLabels';
import { OFFLINE_FLAG_KEY, resetOfflineCheckout } from '../../../../lib/offlineCheckout';
import { CheckoutPage } from './CheckoutPage';
import i18n from '../../../../i18n';

vi.mock('../../../../lib/api/react', () => ({
  useQuery: vi.fn(),
  useOptionalQuery: vi.fn(),
  useIsFromDevice: vi.fn(() => false),
  useMutation: vi.fn(),
  useConnected: vi.fn(() => true),
  useApiClient: vi.fn(() => apiClient),
}));
// What the viewer may do; the tests sell, one is a helper without the cash desk
const permissions = vi.hoisted(() => ({ sale: true }));
vi.mock('../../../../hooks/useEventAccess', () => ({
  useEventAccess: () => ({ isLoading: false, can: () => permissions.sale }),
}));
// SumUp on the device: off unless a test logs in (native/sumup.test.ts tests the hook)
const sumUp = vi.hoisted(() => ({
  available: false,
  mode: 'device' as 'device' | 'oauth' | null,
  connected: undefined as boolean | undefined,
  mayConnect: false,
  connect: vi.fn(async () => {}),
  loggedIn: null as boolean | null,
  merchantCode: 'MH4H92C7' as string | undefined,
  busy: false,
  tapToPay: { available: false, activated: false, name: 'Tap to Pay on iPhone', selected: false },
  login: vi.fn(async () => {}),
  logout: vi.fn(async () => {}),
  openReaderSettings: vi.fn(async () => {}),
  selectTapToPay: vi.fn(),
  prepare: vi.fn(),
  charge: vi.fn(),
}));
vi.mock('../../../../native/sumup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../native/sumup')>()),
  useSumUp: () => sumUp,
}));
// The SumUp Solo in the browser: off unless a test pairs one (lib/sumupSolo.test.ts tests the hook)
const solo = vi.hoisted(() => ({
  oauth: false,
  connected: false,
  mayConnect: false,
  readers: null as
    | { id: string; name: string; status: 'paired' | 'processing'; online?: boolean }[]
    | null,
  mayPair: false,
  error: null as unknown,
  busy: false,
  reader: undefined as { id: string; name: string } | undefined,
  ready: false,
  paying: false,
  connect: vi.fn(async () => {}),
  refresh: vi.fn(async () => {}),
  choose: vi.fn(),
  pair: vi.fn(async () => {}),
  remove: vi.fn(async () => {}),
  cancel: vi.fn(async () => {}),
  charge: vi.fn(),
}));
const soloEnabled = vi.hoisted(() => ({ last: undefined as boolean | undefined }));
vi.mock('../../../../lib/sumupSolo', () => ({
  useSumUpSolo: (enabled: boolean) => {
    soloEnabled.last = enabled;
    return solo;
  },
}));
vi.mock('sonner', () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));
vi.mock('../../../../components/ui/image-with-fallback', () => ({
  ImageWithFallback: () => null,
}));
// The camera is replaced by buttons that "scan" a label
vi.mock('../../../../components/ui/QRCodeScanner', () => ({
  QRCodeScanner: ({ onScanSuccess }: { onScanSuccess: (code: string) => void }) => (
    <div>
      {['jacke0000000000000001', 'hose00000000000000002', 'buch00000000000000003'].map((id) => (
        <button key={id} onClick={() => onScanSuccess(`https://bazarpro.de/products/view/${id}`)}>
          scan {id.slice(0, 4)}
        </button>
      ))}
    </div>
  ),
}));

const ITEMS: Record<string, object> = {
  jacke0000000000000001: {
    eventProductId: 'ep1',
    title: 'Jacke',
    image: null,
    status: 'available',
    price: 12,
    discountPercent: 25,
    listPrice: 9,
    sellerPaidOut: false,
    attributes: [
      { label: 'Größe', labelEn: 'Size', value: '104' },
      { label: 'Farbe', value: 'Blau' },
    ],
    internalNote: 'Haken 12',
  },
  hose00000000000000002: {
    eventProductId: 'ep2',
    title: 'Hose',
    image: null,
    status: 'available',
    price: 6,
    listPrice: 6,
    minimumPrice: 4,
    sellerPaidOut: false,
    attributes: [],
  },
  buch00000000000000003: {
    eventProductId: 'ep3',
    title: 'Buch',
    image: null,
    status: 'sold',
    price: 2,
    listPrice: 2,
    sellerPaidOut: false,
    attributes: [],
  },
};

const sellProducts = vi.fn();
/** For the offline desk; vi.hoisted, as the mock of the api module uses it */
const apiClient = vi.hoisted(() => ({
  query: vi.fn(),
  mutation: vi.fn(),
  batchQuery: vi.fn(async () => []),
  isOnDevice: vi.fn(() => false),
  onAuthChange: vi.fn(() => () => {}),
}));
/** Stable like a real query result; a new array per render would loop */
const NO_OFFERS: never[] = [];

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/events/view/evt1/checkout']}>
      <Routes>
        <Route path="/events/view/:eventId/checkout" element={<CheckoutPage />} />
      </Routes>
    </MemoryRouter>
  );
}

const scan = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name: `scan ${name}` }));
const finish = () => screen.getByRole('button', { name: /Verkauf abschließen/ });
const received = () => screen.getByRole('checkbox', { name: /erhalten/ });

vi.mock('../../../../lib/checkout', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../lib/checkout')>();
  return {
    ...actual,
    playScanBeep: vi.fn(),
    playErrorTone: vi.fn(),
  };
});

/** The event takes cards; everything else as in the beforeEach. */
function takeCards() {
  const items = vi.mocked(useQuery).getMockImplementation()!;
  vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) => {
    if (
      args !== 'skip' &&
      getFunctionName(query as FunctionReference<'query'>) === 'events.getEvent'
    ) {
      return { title: 'Kinderbasar', features: { cardPayments: true } };
    }
    return (items as (query: unknown, args: unknown) => unknown)(query, args);
  }) as typeof useQuery);
}

describe('CheckoutPage', () => {
  it('asks again for the money when the cart changes', async () => {
    renderPage();
    scan('jack');
    await waitFor(() => expect(received()).toBeEnabled());
    fireEvent.click(received());
    expect(finish()).toBeEnabled();

    scan('hose');
    await waitFor(() => expect(screen.getByText('15,00 € erhalten')).toBeInTheDocument());
    expect(received()).not.toBeChecked();
    expect(finish()).toBeDisabled();
  });

  it('is closed to helpers the organizer does not let sell', () => {
    permissions.sale = false;
    renderPage();
    expect(
      screen.getByText(
        'Die Kasse hat dir der Veranstalter nicht freigegeben. Frag ihn, wenn du das übernehmen sollst.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Kamera ausschalten' })).not.toBeInTheDocument();
  });

  it('only focuses the code field automatically when this device uses a hand scanner', async () => {
    const first = renderPage();
    const code = () => screen.getByLabelText('Artikel-Code');
    expect(code()).not.toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Scanner-Einstellungen' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Handscanner' }));
    expect(code()).toHaveFocus();
    first.unmount();
    const second = renderPage();
    expect(code()).toHaveFocus();
    scan('jack');
    await waitFor(() => expect(received()).toBeEnabled());
    fireEvent.click(received());
    finish().focus();
    fireEvent.click(finish());
    await waitFor(() => expect(code()).toHaveFocus());
    fireEvent.click(screen.getByRole('button', { name: 'Scanner-Einstellungen' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Handscanner' }));
    second.unmount();
    renderPage();
    expect(code()).not.toHaveFocus();
  });

  it('runs the camera only when switched on, and remembers it', () => {
    localStorage.removeItem('bazarpro:checkout:camera-enabled');
    renderPage();
    expect(screen.queryByRole('button', { name: 'scan jack' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Kamera einschalten' }));
    expect(screen.getByRole('button', { name: 'scan jack' })).toBeInTheDocument();
    expect(localStorage.getItem('bazarpro:checkout:camera-enabled')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Kamera ausschalten' }));
    expect(screen.queryByRole('button', { name: 'scan jack' })).not.toBeInTheDocument();
  });

  beforeEach(() => {
    permissions.sale = true;
    Object.assign(sumUp, {
      available: false,
      loggedIn: null,
      mode: 'device',
      connected: undefined,
      mayConnect: false,
    });
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('bazarpro:checkout:camera-enabled', 'true');
    resetOfflineCheckout();
    vi.clearAllMocks();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    sellProducts.mockReset().mockResolvedValue({ purchaseIds: ['p1', 'p2'], total: 14 });
    vi.mocked(useMutation).mockReturnValue(
      sellProducts as unknown as ReturnType<typeof useMutation>
    );
    vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) => {
      if (args === 'skip') return undefined;
      const name = getFunctionName(query as FunctionReference<'query'>);
      if (name === 'purchases.getCheckoutItem') {
        return ITEMS[(args as { productId: string }).productId] ?? null;
      }
      return NO_OFFERS;
    }) as typeof useQuery);
  });

  it('offers records only for the selected items and clears the QR with the next cart', async () => {
    const items = vi.mocked(useQuery).getMockImplementation()!;
    const event = { features: { purchaseProofs: { mode: 'suggest', minimum: 8, categories: [] } } };
    vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) => {
      if (getFunctionName(query) === 'events.getEvent') return event;
      return (items as (q: unknown, a: unknown) => unknown)(query, args);
    }) as typeof useQuery);
    sellProducts.mockResolvedValue({ purchaseIds: ['p1', 'p2'], total: 15, proofToken: 'secret' });
    renderPage();
    scan('jack');
    scan('hose');
    await waitFor(() => expect(received()).toBeEnabled());
    const jacket = screen.getByRole('checkbox', { name: 'Jacke' });
    expect(jacket).toBeChecked();
    const coding = () => screen.getByLabelText(/Fahrradcodierung/);
    fireEvent.change(coding(), { target: { value: 'EIN-123' } });
    fireEvent.click(jacket);
    fireEvent.click(jacket);
    expect(coding()).toHaveValue('EIN-123');
    expect(screen.getByRole('checkbox', { name: 'Hose' })).not.toBeChecked();
    fireEvent.click(received());
    fireEvent.click(finish());
    fireEvent.click(await screen.findByText('QR-Code für Käufer'));
    expect(screen.getByLabelText('QR-Code')).toBeInTheDocument();
    expect(sellProducts).toHaveBeenCalledWith(
      expect.objectContaining({
        proofs: [{ productId: 'jacke0000000000000001', coding: 'EIN-123' }],
      })
    );
    // Later than a label that just stays in front of the camera
    const later = Date.now() + 5000;
    const now = vi.spyOn(Date, 'now').mockReturnValue(later);
    scan('jack');
    now.mockRestore();
    expect(screen.queryByLabelText('QR-Code')).not.toBeInTheDocument();
  });

  it('shows every detail and the team note of a scanned item', () => {
    renderPage();
    scan('jack');
    const line = screen.getByTestId('checkout-line');
    expect(within(line).getByText('Größe: 104')).toBeInTheDocument();
    expect(within(line).getByText('Farbe: Blau')).toBeInTheDocument();
    expect(within(line).getByText('Haken 12')).toBeInTheDocument();
  });

  it('books a sale as paid by card when the bazaar takes cards', async () => {
    const withCards = { features: { cardPayments: true } };
    const items = vi.mocked(useQuery).getMockImplementation()!;
    vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) => {
      if (
        args !== 'skip' &&
        getFunctionName(query as FunctionReference<'query'>) === 'events.getEvent'
      ) {
        return withCards;
      }
      return (items as (query: unknown, args: unknown) => unknown)(query, args);
    }) as typeof useQuery);
    renderPage();
    scan('jack');
    await waitFor(() => expect(received()).toBeEnabled());
    fireEvent.click(received());
    expect(finish()).toBeEnabled();

    // Another way to pay is another question: the terminal must have confirmed it
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    expect(finish()).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: '9,00 € mit Karte bezahlt' }));
    fireEvent.click(finish());

    await waitFor(() =>
      expect(sellProducts).toHaveBeenCalledWith({
        items: [{ eventProductId: 'ep1' }],
        buyerEmail: undefined,
        deskSaleId: expect.any(String),
        paymentMethod: 'card',
      })
    );
    expect(await screen.findByText(/Mit Karte bezahlt\./)).toBeInTheDocument();
    // The next buyer pays cash unless the desk says otherwise
    scan('hose');
    await waitFor(() => expect(received()).toBeEnabled());
    expect(screen.getByRole('radio', { name: 'Bar' })).toBeChecked();
  });

  it('without a SumUp login the card is recorded by hand, and the desk offers the login', async () => {
    takeCards();
    Object.assign(sumUp, { available: true, loggedIn: false });
    renderPage();
    scan('jack');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    expect(screen.getByRole('checkbox', { name: '9,00 € mit Karte bezahlt' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bei SumUp anmelden' }));
    expect(sumUp.login).toHaveBeenCalled();
    // Cash stays as it is
    fireEvent.click(screen.getByRole('radio', { name: 'Bar' }));
    expect(screen.queryByText(/SumUp/)).not.toBeInTheDocument();
  });

  it('on a server with SumUp OAuth the desk sends the organizer to the settings', async () => {
    takeCards();
    Object.assign(sumUp, { available: true, mode: 'oauth', connected: false, loggedIn: false });
    const { unmount } = renderPage();
    scan('jack');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    expect(
      screen.getByText(/Der Veranstalter hat noch kein SumUp-Konto verbunden/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /SumUp/ })).not.toBeInTheDocument();
    unmount();

    Object.assign(sumUp, { mayConnect: true });
    renderPage();
    scan('jack');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    // Connected once for the team, in the event settings
    expect(screen.getByRole('link', { name: 'Einstellungen' })).toHaveAttribute(
      'href',
      expect.stringMatching(/\/settings#sumup$/)
    );
    // The card is recorded by hand until then
    expect(screen.getByRole('checkbox', { name: '9,00 € mit Karte bezahlt' })).toBeInTheDocument();
  });

  it('charges the card with SumUp first and books the sale with its code', async () => {
    takeCards();
    Object.assign(sumUp, { available: true, loggedIn: true });
    sumUp.charge.mockResolvedValue({ status: 'successful', transactionCode: 'TEENSK4W2K' });
    renderPage();
    scan('jack');
    scan('hose');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    expect(screen.getByText('Kartenleser')).toBeInTheDocument();
    // The terminal confirms the payment, so there is no tick to set
    expect(screen.queryByRole('checkbox', { name: /bezahlt/ })).not.toBeInTheDocument();
    const charge = screen.getByRole('button', { name: 'Mit Karte kassieren' });
    await waitFor(() => expect(charge).toBeEnabled());
    expect(sumUp.prepare).toHaveBeenCalled();
    fireEvent.click(charge);

    await waitFor(() =>
      expect(sellProducts).toHaveBeenCalledWith({
        items: [{ eventProductId: 'ep1' }, { eventProductId: 'ep2' }],
        buyerEmail: undefined,
        deskSaleId: expect.any(String),
        paymentMethod: 'card',
        cardTransactionCode: 'TEENSK4W2K',
      })
    );
    const { deskSaleId } = sellProducts.mock.calls[0][0] as { deskSaleId: string };
    // The payment carries the sale's ID, so it can be found in SumUp
    expect(sumUp.charge).toHaveBeenCalledWith({
      total: 15,
      foreignTransactionId: deskSaleId,
      title: 'Kinderbasar',
    });
    expect(await screen.findByText(/Mit Karte bezahlt\./)).toBeInTheDocument();
  });

  it('books nothing when the card payment fails', async () => {
    takeCards();
    Object.assign(sumUp, { available: true, loggedIn: true });
    sumUp.charge.mockResolvedValue({ status: 'failed', code: 'cancelled' });
    renderPage();
    scan('jack');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    const charge = screen.getByRole('button', { name: 'Mit Karte kassieren' });
    await waitFor(() => expect(charge).toBeEnabled());
    fireEvent.click(charge);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Zahlung abgebrochen.'));
    expect(sellProducts).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('checkout-line')).toHaveLength(1);
  });

  it('asks the cashier when SumUp cannot say whether the card was charged', async () => {
    takeCards();
    Object.assign(sumUp, { available: true, loggedIn: true });
    sumUp.charge.mockResolvedValue({ status: 'unknown' });
    renderPage();
    scan('jack');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    const charge = screen.getByRole('button', { name: 'Mit Karte kassieren' });
    await waitFor(() => expect(charge).toBeEnabled());
    fireEvent.click(charge);

    expect(await screen.findByText('Zahlung unklar')).toBeInTheDocument();
    expect(sellProducts).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ist bezahlt – Verkauf buchen' }));
    await waitFor(() =>
      expect(sellProducts).toHaveBeenCalledWith(
        expect.objectContaining({ paymentMethod: 'card', cardTransactionCode: undefined })
      )
    );
  });

  it('takes no card below SumUp’s minimum', async () => {
    takeCards();
    Object.assign(sumUp, { available: true, loggedIn: true });
    const cheap = vi.mocked(useQuery).getMockImplementation()!;
    vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) => {
      const result = (cheap as (query: unknown, args: unknown) => unknown)(query, args);
      return result && typeof result === 'object' && 'listPrice' in result
        ? { ...result, listPrice: 0.5 }
        : result;
    }) as typeof useQuery);
    renderPage();
    scan('jack');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    expect(
      screen.getByText('SumUp nimmt Karten erst ab 1,00 €. Bitte bar kassieren.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mit Karte kassieren' })).toBeDisabled();
  });

  it('offers no card without the setting', async () => {
    renderPage();
    scan('jack');
    await waitFor(() => expect(received()).toBeEnabled());
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('names the details of an item in the language of the app', async () => {
    await i18n.changeLanguage('en');
    try {
      renderPage();
      scan('jack');
      const line = screen.getByTestId('checkout-line');
      expect(within(line).getByText('Size: 104')).toBeInTheDocument();
      // Without an English label the German one stays
      expect(within(line).getByText('Farbe: Blau')).toBeInTheDocument();
    } finally {
      await i18n.changeLanguage('de');
    }
  });

  it('adds scanned items once, sums the current prices and sells them together', async () => {
    renderPage();
    scan('jack');
    scan('jack'); // the camera sees the same label again
    scan('hose');

    // The newest first, right below the scanner; sold in the order they were scanned
    const lines = screen.getAllByTestId('checkout-line');
    expect(lines).toHaveLength(2);
    expect(within(lines[0]).getByText('Hose')).toBeInTheDocument();
    expect(within(lines[1]).getByText('Größe: 104')).toBeInTheDocument();
    expect(screen.getByText('15,00 €')).toBeInTheDocument();

    expect(screen.getByText('15,00 € erhalten')).toBeInTheDocument();
    expect(finish()).toBeDisabled();
    fireEvent.click(received());
    fireEvent.click(finish());

    await waitFor(() =>
      expect(sellProducts).toHaveBeenCalledWith({
        items: [{ eventProductId: 'ep1' }, { eventProductId: 'ep2' }],
        buyerEmail: undefined,
        deskSaleId: expect.any(String),
      })
    );
    expect(await screen.findByText('2 Artikel verkauft')).toBeInTheDocument();
    expect(screen.queryAllByTestId('checkout-line')).toHaveLength(0);
    expect(localStorage.getItem('bazarpro:checkout:cart:evt1')).toBeNull();
  });

  it('works out the change for what the buyer handed over', async () => {
    renderPage();
    scan('jack');
    scan('hose');
    await waitFor(() => expect(screen.getByText('15,00 € erhalten')).toBeInTheDocument());
    expect(screen.queryByTestId('checkout-change')).not.toBeInTheDocument();

    const given = screen.getByLabelText('Gegeben');
    fireEvent.change(given, { target: { value: '20' } });
    expect(screen.getByTestId('checkout-change')).toHaveTextContent('Rückgeld 5,00 €');
    fireEvent.change(given, { target: { value: '12,50' } });
    expect(screen.getByTestId('checkout-change')).toHaveTextContent('Es fehlen 2,50 €');
    fireEvent.change(given, { target: { value: 'zwanzig' } });
    expect(screen.getByText('Betrag wie 20 oder 20,50')).toBeInTheDocument();
    expect(screen.queryByTestId('checkout-change')).not.toBeInTheDocument();
    // Only a help: the money is still ticked by hand
    expect(received()).not.toBeChecked();
    expect(finish()).toBeDisabled();
  });

  it('warns, without blocking, when the tick and "Gegeben" disagree or the change is unlikely', async () => {
    renderPage();
    scan('jack');
    scan('hose');
    await waitFor(() => expect(received()).toBeEnabled());
    const given = screen.getByLabelText('Gegeben');
    fireEvent.change(given, { target: { value: '10' } });
    fireEvent.click(received());
    // The tick stays by hand: the sale can still be completed
    expect(finish()).toBeEnabled();
    expect(screen.getByText(/Laut „Gegeben“ fehlen noch 5,00 €/)).toBeInTheDocument();

    fireEvent.change(given, { target: { value: '1000000' } });
    expect(screen.getByText(/Rückgeld über 500 €/)).toBeInTheDocument();
    expect(screen.getByTestId('checkout-change')).toHaveTextContent('Rückgeld 999.985,00 €');
  });

  it('keeps the change in sight after the sale and "Gegeben" over a reload', async () => {
    renderPage();
    scan('jack');
    scan('hose');
    await waitFor(() => expect(received()).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Gegeben'), { target: { value: '20' } });
    expect(sessionStorage.getItem('bazarpro.checkout.given.evt1')).toBe('20');
    fireEvent.click(received());
    fireEvent.click(finish());
    expect(await screen.findByText('Rückgeld 5,00 €.')).toBeInTheDocument();
    // The next buyer starts with an empty field
    expect(sessionStorage.getItem('bazarpro.checkout.given.evt1')).toBeNull();
  });

  it('folds the receipt email away until it is asked for', async () => {
    renderPage();
    scan('jack');
    expect(screen.queryByLabelText('Beleg per E-Mail (optional)')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Beleg per E-Mail' }));
    fireEvent.change(screen.getByLabelText('Beleg per E-Mail (optional)'), {
      target: { value: 'kaeufer@example.org' },
    });
    await waitFor(() => expect(received()).toBeEnabled());
    fireEvent.click(received());
    fireEvent.click(finish());
    await waitFor(() =>
      expect(sellProducts).toHaveBeenCalledWith(
        expect.objectContaining({ buyerEmail: 'kaeufer@example.org' })
      )
    );
  });

  it('opens the full-screen desk and leaves it again', () => {
    render(
      <MemoryRouter initialEntries={['/events/view/evt1/checkout']}>
        <Routes>
          <Route path="/events/view/:eventId/checkout" element={<CheckoutPage />} />
          <Route
            path="/events/view/:eventId/checkout/fullscreen"
            element={<CheckoutPage fullscreen />}
          />
        </Routes>
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('link', { name: 'Vollbild-Kasse' }));
    // Its own bar: online state and the way back, no page title
    expect(screen.getByText('Online')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kasse verlassen' }));
    expect(screen.getByRole('heading', { level: 1, name: /^Kasse/ })).toBeInTheDocument();
  });

  it('links scanned products to their product page', () => {
    renderPage();
    scan('jack');

    const line = screen.getByTestId('checkout-line');
    const links = within(line).getAllByRole('link');
    expect(links.length).toBeGreaterThanOrEqual(1);
    expect(
      links.some((link) => link.getAttribute('href') === '/products/view/jacke0000000000000001')
    ).toBe(true);
  });

  it('plays a beep on scan when sound is enabled, and respects sound toggle', async () => {
    const { playScanBeep } = await import('../../../../lib/checkout');
    renderPage();
    expect(screen.getByRole('button', { name: 'Signalton ausschalten' })).toBeInTheDocument();

    scan('jack');
    expect(playScanBeep).toHaveBeenCalledTimes(1);

    // Toggle sound off
    fireEvent.click(screen.getByRole('button', { name: 'Signalton ausschalten' }));
    expect(screen.getByRole('button', { name: 'Signalton einschalten' })).toBeInTheDocument();

    scan('hose');
    // Still 1, did not beep when sound was off
    expect(playScanBeep).toHaveBeenCalledTimes(1);
  });

  it('persists scanned items in cache and reloads them on revisit', () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/events/view/evt1/checkout']}>
        <Routes>
          <Route path="/events/view/:eventId/checkout" element={<CheckoutPage />} />
        </Routes>
      </MemoryRouter>
    );

    scan('jack');
    scan('hose');
    expect(screen.getAllByTestId('checkout-line')).toHaveLength(2);

    // Leaving the page
    unmount();

    // Returning to the checkout page
    render(
      <MemoryRouter initialEntries={['/events/view/evt1/checkout']}>
        <Routes>
          <Route path="/events/view/:eventId/checkout" element={<CheckoutPage />} />
        </Routes>
      </MemoryRouter>
    );

    const reloadedLines = screen.getAllByTestId('checkout-line');
    expect(reloadedLines).toHaveLength(2);
    expect(within(reloadedLines[0]).getByText('Hose')).toBeInTheDocument();
    expect(within(reloadedLines[1]).getByText('Jacke')).toBeInTheDocument();
  });

  it('empties the cart only after asking, and keeps everything on cancel', async () => {
    const first = renderPage();
    scan('jack');
    scan('hose');
    scan('buch');
    fireEvent.change(screen.getByLabelText('Gegeben'), { target: { value: '20' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Preis' }), {
      target: { value: 'negotiated' },
    });
    fireEvent.change(screen.getByLabelText('Verhandelter Preis'), { target: { value: '5' } });

    fireEvent.click(screen.getByRole('button', { name: 'Leeren' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Warenkorb leeren?' });
    expect(dialog).toHaveTextContent(
      'Das entfernt 2 Artikel für 14,00 €. Dazu 1 Eintrag, der noch nicht verkauft werden kann.'
    );
    const cancel = within(dialog).getByRole('button', { name: 'Abbrechen' });
    await waitFor(() => expect(cancel).toHaveFocus());
    fireEvent.click(cancel);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.getAllByTestId('checkout-line')).toHaveLength(3);
    expect(screen.getByLabelText('Gegeben')).toHaveValue('20');
    expect(screen.getByLabelText('Verhandelter Preis')).toHaveValue('5');

    fireEvent.click(screen.getByRole('button', { name: 'Leeren' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Alles entfernen' }));
    expect(screen.queryAllByTestId('checkout-line')).toHaveLength(0);
    expect(localStorage.getItem('bazarpro:checkout:cart:evt1')).toBeNull();
    first.unmount();
    renderPage();
    expect(screen.queryAllByTestId('checkout-line')).toHaveLength(0);
  });

  it('goes back to the code field of a hand scanner, not to the button that empties', async () => {
    localStorage.setItem('bazarpro:checkout:hand-scanner', 'true');
    renderPage();
    scan('jack');
    fireEvent.click(screen.getByRole('button', { name: 'Leeren' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.getByLabelText('Artikel-Code')).toHaveFocus());
    const remove = screen.getByRole('button', { name: 'Aus dem Warenkorb' });
    remove.focus();
    fireEvent.click(remove);
    expect(screen.getByLabelText('Artikel-Code')).toHaveFocus();
  });

  it('negotiated price within the minimum price only', async () => {
    renderPage();
    scan('hose');
    fireEvent.change(screen.getByRole('combobox', { name: 'Preis' }), {
      target: { value: 'negotiated' },
    });
    fireEvent.change(screen.getByLabelText('Verhandelter Preis'), { target: { value: '3' } });
    expect(screen.getByText(/Preis zwischen 4,00 € und 6,00 €/)).toBeInTheDocument();
    // An invalid price does not count: nothing to confirm yet
    expect(finish()).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Verhandelter Preis'), { target: { value: '4,5' } });
    fireEvent.click(received());
    fireEvent.click(finish());
    await waitFor(() =>
      expect(sellProducts).toHaveBeenCalledWith({
        items: [{ eventProductId: 'ep2', negotiatedPrice: 4.5 }],
        buyerEmail: undefined,
        deskSaleId: expect.any(String),
      })
    );
  });

  describe('reserved items (#430)', () => {
    const RESERVATION = {
      _id: 'r1',
      number: 7,
      name: 'Erika Muster',
      until: Date.now() + 86_400_000,
      productIds: ['jacke0000000000000001', 'hose00000000000000002'],
    };
    const ANSWER = [RESERVATION];
    const held: Record<string, object> = Object.fromEntries(
      RESERVATION.productIds.map((id) => [id, { ...ITEMS[id], reservation: RESERVATION }])
    );

    beforeEach(() => {
      const others = vi.mocked(useQuery).getMockImplementation()!;
      vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) => {
        const name = getFunctionName(query as FunctionReference<'query'>);
        if (name === 'purchases.getCheckoutItem' && args !== 'skip') {
          return held[(args as { productId: string }).productId] ?? null;
        }
        if (name === 'reservations.getForDesk' && args !== 'skip') return ANSWER;
        return (others as (q: unknown, a: unknown) => unknown)(query, args);
      }) as typeof useQuery);
    });

    const sold = async () => {
      await waitFor(() => expect(received()).toBeEnabled());
      fireEvent.click(received());
      fireEvent.click(finish());
      await waitFor(() => expect(sellProducts).toHaveBeenCalled());
      return (sellProducts.mock.calls[0][0] as { items: object[] }).items;
    };

    it('come into the cart by the pickup number and are sold with it', async () => {
      renderPage();
      fireEvent.click(screen.getByRole('button', { name: /Reservierung abrufen/ }));
      const search = screen.getByLabelText('Abholnummer oder Name');
      fireEvent.change(search, { target: { value: '8' } });
      expect(screen.getByText(/Keine offene Reservierung mit „8“/)).toBeInTheDocument();
      fireEvent.change(search, { target: { value: '7' } });
      fireEvent.submit(search);
      expect(screen.getByText('Reservierung 7 · Erika Muster: alle 2 Artikel')).toBeInTheDocument();
      expect(await sold()).toEqual([
        expect.objectContaining({ eventProductId: 'ep1', reservationId: 'r1' }),
        expect.objectContaining({ eventProductId: 'ep2', reservationId: 'r1' }),
      ]);
    });

    it('block the sale to somebody else until the desk decides so', async () => {
      renderPage();
      scan('jack');
      const line = screen.getByTestId('checkout-line');
      expect(
        within(line).getByText('Reserviert für Nr. 7 (Erika Muster). Ist das der Käufer?')
      ).toBeInTheDocument();
      expect(received()).toBeDisabled();
      fireEvent.click(within(line).getByRole('button', { name: 'An jemand anderen verkaufen' }));
      fireEvent.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Trotzdem verkaufen' })
      );
      expect(
        screen.getByText('Wird trotz der Reservierung von Erika Muster verkauft')
      ).toBeInTheDocument();
      expect(await sold()).toEqual([
        expect.objectContaining({ eventProductId: 'ep1', despite: ['r1'] }),
      ]);
    });

    it('scanned one by one, the rest comes along on request', () => {
      renderPage();
      scan('jack');
      fireEvent.click(screen.getByRole('button', { name: 'Ja, Nr. 7 abrufen' }));
      expect(screen.getAllByTestId('checkout-line')).toHaveLength(2);
      fireEvent.click(screen.getAllByRole('button', { name: 'Aus dem Warenkorb' })[0]);
      expect(screen.getByText(/Erika Muster: 1 von 2 Artikeln/)).toBeInTheDocument();
    });
  });

  describe('a price agreed with a buyer (#474)', () => {
    const OFFER = {
      _id: 'o1',
      amount: 4.5,
      buyerName: 'Erika Muster',
      status: 'accepted',
      createdAt: 0,
      code: '4711',
    };
    const answer = (offers: object[] | undefined) => {
      const others = vi.mocked(useQuery).getMockImplementation()!;
      vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) => {
        const name = getFunctionName(query as FunctionReference<'query'>);
        if (name === 'offers.getAcceptedOffersForEventProduct' && args !== 'skip') return offers;
        return (others as (q: unknown, a: unknown) => unknown)(query, args);
      }) as typeof useQuery);
    };
    const sold = async () => {
      await waitFor(() => expect(received()).toBeEnabled());
      fireEvent.click(received());
      fireEvent.click(finish());
      await waitFor(() => expect(sellProducts).toHaveBeenCalled());
      return (sellProducts.mock.calls[0][0] as { items: object[] }).items;
    };

    it('asks for the buyer, then takes the agreed price', async () => {
      answer([OFFER]);
      renderPage();
      scan('hose');
      expect(screen.getByTestId('checkout-claim')).toHaveTextContent(
        'Für Erika Muster sind 4,50 € vereinbart (Code 4711). Ist das der Käufer?'
      );
      expect(received()).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: 'Ja, 4,50 €' }));
      expect(screen.getByText('4,50 € erhalten')).toBeInTheDocument();
      expect(await sold()).toEqual([{ eventProductId: 'ep2', offerId: 'o1' }]);
    });

    it('goes to somebody else only after a second question', async () => {
      answer([OFFER]);
      renderPage();
      scan('hose');
      expect(received()).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: 'An jemand anderen verkaufen' }));
      const dialog = screen.getByRole('alertdialog');
      expect(dialog).toHaveTextContent('„Hose“ ist Erika Muster für 4,50 € zugesagt.');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Trotzdem verkaufen' }));
      expect(
        screen.getByText('Wird trotz der Vereinbarung mit Erika Muster verkauft')
      ).toBeInTheDocument();
      expect(await sold()).toEqual([{ eventProductId: 'ep2', despite: ['o1'] }]);
    });

    it('asks again when the desk goes back to the price on the label', () => {
      answer([OFFER]);
      renderPage();
      scan('hose');
      fireEvent.click(screen.getByRole('button', { name: 'Ja, 4,50 €' }));
      fireEvent.change(screen.getByRole('combobox', { name: 'Preis' }), {
        target: { value: 'list' },
      });
      expect(screen.getByTestId('checkout-claim')).toBeInTheDocument();
      expect(received()).toBeDisabled();
    });

    it('sells nothing before it is known whether a price is agreed', () => {
      answer(undefined);
      renderPage();
      scan('hose');
      expect(screen.getByTestId('checkout-line')).toHaveTextContent('Hose');
      expect(screen.getByText('0,00 € erhalten')).toBeInTheDocument();
      expect(received()).toBeDisabled();
    });
  });

  it('names what goes when the cart holds nothing to sell (#480)', async () => {
    renderPage();
    scan('buch');
    fireEvent.click(screen.getByRole('button', { name: 'Leeren' }));
    const dialog = await screen.findByRole('alertdialog', { name: '1 Eintrag entfernen?' });
    expect(dialog).not.toHaveTextContent('0 Artikel');
  });

  describe('what the time means (#489, #495)', () => {
    const HOUR = 3_600_000;
    const at = (event: object) => {
      const others = vi.mocked(useQuery).getMockImplementation()!;
      const answered = { title: 'Kinderbasar', ...event };
      vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) =>
        getFunctionName(query as FunctionReference<'query'>) === 'events.getEvent'
          ? answered
          : (others as (q: unknown, a: unknown) => unknown)(query, args)) as typeof useQuery);
      renderPage();
    };

    it('says that the bazaar is not today, without blocking the sale', async () => {
      at({ startDate: Date.now() + 48 * HOUR, endDate: Date.now() + 54 * HOUR });
      expect(screen.getByText(/Der Basar ist erst am/)).toBeInTheDocument();
      scan('hose');
      await waitFor(() => expect(received()).toBeEnabled());
    });

    it('says that the bazaar is over', () => {
      at({ startDate: Date.now() - 54 * HOUR, endDate: Date.now() - 48 * HOUR });
      expect(screen.getByText(/zu Ende\. Verkäufe zählen weiterhin\./)).toBeInTheDocument();
    });

    it('says since when sellers lower their prices, and how far', () => {
      at({
        startDate: Date.now() - 3 * HOUR,
        endDate: Date.now() + HOUR,
        features: { discounts: true, discountStartsAt: Date.now() - 1000, maxDiscountPercent: 40 },
      });
      expect(screen.getByTestId('discount-phase')).toHaveTextContent(
        /Rabattphase seit \d+:\d\d Uhr, bis zu 40 %/
      );
    });

    it('can be closed and stays away, also after a reload', () => {
      const over = { startDate: Date.now() - 54 * HOUR, endDate: Date.now() - 48 * HOUR };
      at(over);
      fireEvent.click(screen.getByRole('button', { name: 'Hinweis schließen' }));
      expect(screen.queryByText(/zu Ende\./)).toBeNull();
      cleanup();
      at(over);
      expect(screen.queryByText(/zu Ende\./)).toBeNull();
      sessionStorage.clear();
    });
  });

  it('shows what is too much in the own till until it is settled (#488)', () => {
    const others = vi.mocked(useQuery).getMockImplementation()!;
    const row = {
      title: 'Ski',
      amount: 3,
      reason: 'product.notForSale',
      soldAt: Date.now(),
      cashier: 'Tarek',
      paymentMethod: 'cash',
      validReceipt: '3B8E-1600',
      validCashier: 'Sofie',
    };
    const answered = [
      { ...row, _id: 'c1', mine: true },
      { ...row, _id: 'c2', title: 'Helm', mine: false },
      { ...row, _id: 'c3', title: 'Rad', mine: true, resolvedAt: 1 },
    ];
    vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) =>
      getFunctionName(query as FunctionReference<'query'>) === 'purchases.getSaleConflicts'
        ? answered
        : (others as (q: unknown, a: unknown) => unknown)(query, args)) as typeof useQuery);
    renderPage();
    const notice = screen.getByTestId('desk-conflict');
    expect(notice).toHaveTextContent('Du hast 3,00 € zu viel in der Kasse.');
    expect(notice).toHaveTextContent(
      'Gültig ist Beleg 3B8E-1600 von Sofie. Bitte dem Käufer zurückgeben.'
    );
  });

  it('a sold item blocks the sale until it is removed', () => {
    renderPage();
    scan('jack');
    scan('buch');
    expect(screen.getByText('Bereits verkauft.')).toBeInTheDocument();
    expect(finish()).toBeDisabled();

    const buch = screen.getAllByTestId('checkout-line')[0];
    fireEvent.click(within(buch).getByRole('button', { name: 'Aus dem Warenkorb' }));
    expect(finish()).toBeDisabled();
    fireEvent.click(received());
    expect(finish()).toBeEnabled();
  });
});

describe('CheckoutPage: what a scan sounds and looks like (#438)', () => {
  const answers: Record<string, object | null | undefined> = {};
  const { jacke0000000000000001: jacke, hose00000000000000002: hose } = ITEMS;
  let beep: ReturnType<typeof vi.fn>;
  let error: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem('bazarpro:checkout:camera-enabled', 'true');
    for (const id of Object.keys(answers)) delete answers[id];
    vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) => {
      if (args === 'skip') return undefined;
      const name = getFunctionName(query as FunctionReference<'query'>);
      return name === 'purchases.getCheckoutItem'
        ? answers[(args as { productId: string }).productId]
        : NO_OFFERS;
    }) as typeof useQuery);
    const checkout = await import('../../../../lib/checkout');
    beep = vi.mocked(checkout.playScanBeep);
    error = vi.mocked(checkout.playErrorTone);
    beep.mockClear();
    error.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  const page = () => (
    <MemoryRouter initialEntries={['/events/view/evt1/checkout']}>
      <Routes>
        <Route path="/events/view/:eventId/checkout" element={<CheckoutPage />} />
      </Routes>
    </MemoryRouter>
  );
  const said = () =>
    screen
      .getAllByRole('status')
      .map((region) => region.textContent)
      .join('');

  it('beeps once per item when its answer is there, in whatever order the answers come', () => {
    const desk = render(page());
    scan('jack');
    scan('hose');
    expect(screen.getAllByText('Wird geprüft…')).toHaveLength(2);
    expect(beep).not.toHaveBeenCalled();
    expect(screen.queryByText('9,00 €')).not.toBeInTheDocument();
    expect(finish()).toBeDisabled();

    answers.hose00000000000000002 = hose;
    desk.rerender(page());
    expect(beep).toHaveBeenCalledTimes(1);
    expect(said()).toBe('Hose: 6,00 €');
    // One still waits: no sale yet
    expect(received()).toBeDisabled();

    answers.jacke0000000000000001 = jacke;
    desk.rerender(page());
    expect(beep).toHaveBeenCalledTimes(2);
    expect(said()).toBe('Jacke: 9,00 €');
    expect(received()).toBeEnabled();
    expect(error).not.toHaveBeenCalled();
  });

  it('is silent when a price changes and after a reload, but says when an item is gone (#495)', () => {
    answers.hose00000000000000002 = hose;
    const desk = render(page());
    scan('hose');
    expect(beep).toHaveBeenCalledTimes(1);
    answers.hose00000000000000002 = { ...hose, listPrice: 5 };
    desk.rerender(page());
    expect(screen.getByText('5,00 € erhalten')).toBeInTheDocument();
    expect(error).not.toHaveBeenCalled();
    // Sold at another desk meanwhile: nobody scanned it, so the desk has to be told
    answers.hose00000000000000002 = { ...hose, status: 'sold' };
    desk.rerender(page());
    expect(screen.getByText('Bereits verkauft.')).toBeInTheDocument();
    expect(said()).toBe('„Hose“ geht nicht mehr: Bereits verkauft.');
    expect(error).toHaveBeenCalledTimes(1);
    desk.unmount();
    answers.hose00000000000000002 = hose;
    render(page());
    expect(screen.getByText('6,00 € erhalten')).toBeInTheDocument();
    expect(beep).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('counts only what can be sold, and tells the rest apart', () => {
    Object.assign(answers, ITEMS);
    render(page());
    scan('jack');
    scan('hose');
    scan('buch');
    expect(beep).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledTimes(1);
    expect(said()).toBe('Buch: Bereits verkauft.');
    expect(screen.getByRole('heading', { name: /Warenkorb/ })).toHaveTextContent(
      '2 Artikel · 1 zu klären'
    );
    expect(screen.getByText('Summe (2 Artikel)')).toBeInTheDocument();
    expect(screen.getByText('15,00 € erhalten')).toBeInTheDocument();
    expect(received()).toBeDisabled();
  });

  it.each([
    ['unknown', null, 'Gehört nicht zu diesem Basar.'],
    ['not accepted', { ...hose, status: 'announced' }, /Nicht angenommen/],
    ['sold', { ...hose, status: 'sold' }, 'Bereits verkauft.'],
    ['returned', { ...hose, status: 'returned' }, 'Zurückgegeben, nicht mehr im Verkauf.'],
    ['donated', { ...hose, status: 'donated' }, 'Gespendet, nicht mehr im Verkauf.'],
    ['rejected', { ...hose, status: 'rejected' }, 'Bei der Annahme abgelehnt, nicht im Verkauf.'],
  ])('an item that is %s adds nothing and can be removed right there', (_, answer, problem) => {
    answers.hose00000000000000002 = answer;
    render(page());
    scan('hose');
    expect(beep).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
    expect(screen.getByText('0,00 € erhalten')).toBeInTheDocument();
    const line = screen.getByTestId('checkout-line');
    expect(within(line).getByText(problem)).toBeInTheDocument();
    fireEvent.click(within(line).getByRole('button', { name: 'Aus dem Warenkorb' }));
    expect(screen.queryByTestId('checkout-line')).not.toBeInTheDocument();
  });

  it('takes the answer kept on the device for unchecked until the backend confirmed it', () => {
    answers.hose00000000000000002 = hose;
    vi.mocked(useIsFromDevice).mockReturnValue(true);
    const desk = render(page());
    scan('hose');
    expect(screen.getByText('Wird geprüft…')).toBeInTheDocument();
    expect(beep).not.toHaveBeenCalled();
    vi.mocked(useIsFromDevice).mockReturnValue(false);
    answers.hose00000000000000002 = { ...hose, status: 'sold' };
    desk.rerender(page());
    expect(screen.getByText('Bereits verkauft.')).toBeInTheDocument();
    expect(beep).not.toHaveBeenCalled();
  });

  it('names a duplicate, but not while the label just stays in front of the camera', () => {
    Object.assign(answers, ITEMS);
    vi.useFakeTimers({ toFake: ['Date'] });
    render(page());
    for (let i = 0; i < 5; i++) {
      scan('hose');
      vi.setSystemTime(Date.now() + 2000);
    }
    expect(beep).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + 3000);
    scan('hose');
    expect(error).toHaveBeenCalledTimes(1);
    expect(screen.getByText('„Hose“ liegt schon im Warenkorb.')).toBeVisible();
    expect(screen.getAllByTestId('checkout-line')).toHaveLength(1);
  });

  it('says what a wrong code is, also that of a training label', () => {
    render(page());
    const type = (code: string) => {
      fireEvent.change(screen.getByLabelText('Artikel-Code'), { target: { value: code } });
      fireEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
    };
    type('4006381333931');
    expect(screen.getByText('Das ist kein Artikel-Etikett.')).toBeVisible();
    for (const code of [labelUrl(TRAINING_ITEMS[0].id), 'TEST2']) {
      type(code);
      expect(
        screen.getByText(
          'Das ist ein Testetikett. Es gilt nur in der Übung, nicht an der echten Kasse.'
        )
      ).toBeVisible();
    }
    expect(screen.queryByTestId('checkout-line')).not.toBeInTheDocument();
    expect(error).toHaveBeenCalledTimes(3);
  });
});

describe('CheckoutPage on a phone', () => {
  const width = window.innerWidth;
  beforeEach(() => {
    window.innerWidth = 390;
    localStorage.clear();
    localStorage.setItem('bazarpro:checkout:camera-enabled', 'true');
    vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) => {
      if (args === 'skip') return undefined;
      const name = getFunctionName(query as FunctionReference<'query'>);
      if (name === 'purchases.getCheckoutItem') {
        return ITEMS[(args as { productId: string }).productId] ?? null;
      }
      return NO_OFFERS;
    }) as typeof useQuery);
  });
  afterEach(() => void (window.innerWidth = width));

  it('offers amounts above the sum due, which fill in "Gegeben" and confirm nothing (#440)', () => {
    renderPage();
    scan('jack');
    scan('hose');
    fireEvent.change(screen.getByRole('combobox', { name: 'Preis' }), {
      target: { value: 'negotiated' },
    });
    fireEvent.change(screen.getByLabelText('Verhandelter Preis'), { target: { value: '4,5' } });
    fireEvent.click(screen.getByRole('button', { name: /Kassieren/ }));
    const sheet = screen.getByRole('dialog');
    const amounts = within(sheet)
      .getAllByRole('button', { name: /^[\d.]+ €$/ })
      .map((button) => button.textContent);
    expect(amounts).toEqual(['14 €', '15 €', '20 €']);
    fireEvent.click(within(sheet).getByRole('button', { name: '15 €' }));
    fireEvent.click(within(sheet).getByRole('button', { name: '20 €' }));
    expect(within(sheet).getByLabelText('Gegeben')).toHaveValue('20');
    expect(within(sheet).getByTestId('checkout-change')).toHaveTextContent('Rückgeld 6,50 €');
    expect(received()).not.toBeChecked();
    expect(finish()).toBeDisabled();
  });

  it('shows the same count in the cart and in the bar (#438)', () => {
    renderPage();
    scan('jack');
    scan('hose');
    scan('buch');
    expect(screen.getAllByText('2 Artikel', { exact: false })).toHaveLength(2);
    expect(screen.queryByText('3 Artikel', { exact: false })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Kassieren/ })).toBeDisabled();
  });
});

describe('CheckoutPage and the scanner of the tab bar (#412)', () => {
  function ScannerStub() {
    const navigate = useNavigate();
    const current = useLocation().state as { addProductId?: string } | null;
    const state = { addProductId: 'jacke0000000000000001' };
    return (
      <>
        <span data-testid="state">{current?.addProductId}</span>
        <button onClick={() => navigate('/events/view/evt1/checkout', { state })}>
          to checkout
        </button>
      </>
    );
  }

  beforeEach(() => vi.mocked(useConnected).mockReturnValue(true));
  it('puts the item into a cart that is open already, once', async () => {
    render(
      <MemoryRouter initialEntries={['/events/view/evt1/checkout']}>
        <ScannerStub />
        <Routes>
          <Route path="/events/view/:eventId/checkout" element={<CheckoutPage />} />
        </Routes>
      </MemoryRouter>
    );
    scan('hose');
    expect(await screen.findByText('Hose')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'to checkout' }));
    expect(await screen.findByText('Jacke')).toBeInTheDocument();
    expect(screen.getByText('Hose')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'to checkout' }));
    expect(screen.getAllByText('Jacke')).toHaveLength(1);
    // The way here is used up: the browser would repeat it after a reload
    expect(screen.getByTestId('state')).toBeEmptyDOMElement();
  });
});

describe('CheckoutPage without internet (browser tab)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('bazarpro:checkout:camera-enabled', 'true');
    resetOfflineCheckout();
    vi.clearAllMocks();
    sellProducts.mockReset().mockResolvedValue({ purchaseIds: ['p1'], total: 9 });
    vi.mocked(useMutation).mockReturnValue(
      sellProducts as unknown as ReturnType<typeof useMutation>
    );
    vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) => {
      if (args === 'skip') return undefined;
      const name = getFunctionName(query as FunctionReference<'query'>);
      if (name === 'purchases.getCheckoutItem') {
        // Without a connection a new item stays unanswered
        return ITEMS[(args as { productId: string }).productId];
      }
      return NO_OFFERS;
    }) as typeof useQuery);
  });
  afterEach(() => {
    vi.mocked(useConnected).mockReturnValue(true);
  });

  it('takes no money it cannot book, and says so for as long as it lasts (#406)', async () => {
    vi.mocked(useConnected).mockReturnValue(true);
    const page = renderPage();
    scan('jack');
    fireEvent.click(received());
    expect(finish()).toBeEnabled();

    vi.mocked(useConnected).mockReturnValue(false);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    page.rerender(
      <MemoryRouter initialEntries={['/events/view/evt1/checkout']}>
        <Routes>
          <Route path="/events/view/:eventId/checkout" element={<CheckoutPage />} />
        </Routes>
      </MemoryRouter>
    );
    expect(
      await screen.findByText('Keine Verbindung. Bitte noch kein Geld annehmen.', {
        selector: '[role=status] *',
      })
    ).toBeInTheDocument();
    expect(finish()).toBeDisabled();
    expect(received()).toBeDisabled();
    expect(screen.queryByText('Online')).not.toBeInTheDocument();
    expect(screen.getByText('Jacke')).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it('asks again with the same ID when the answer to a sale got lost', async () => {
    vi.mocked(useConnected).mockReturnValue(true);
    sellProducts
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ purchaseIds: ['p1'], total: 9 });
    renderPage();
    scan('jack');
    fireEvent.click(received());
    fireEvent.click(finish());
    expect(await screen.findByText('Der Verkauf ist noch nicht bestätigt')).toBeInTheDocument();
    await waitFor(() => expect(sellProducts).toHaveBeenCalledTimes(2), { timeout: 4000 });
    expect(sellProducts.mock.calls[1][0]).toEqual(sellProducts.mock.calls[0][0]);
    await waitFor(() => expect(screen.queryByTestId('checkout-line')).not.toBeInTheDocument());
  });
});

describe('CheckoutPage without internet (app)', () => {
  // Nobody signed in: the files of no user (deviceFiles)
  const STORE = 'bazarpro:users:none:offline-checkout:evt1';
  const copy = {
    takenAt: new Date('2026-10-24T09:30:00').getTime(),
    items: [
      { ...ITEMS.jacke0000000000000001, productId: 'jacke0000000000000001', offers: [] },
      { ...ITEMS.buch00000000000000003, productId: 'buch00000000000000003', offers: [] },
    ],
  };
  const queue = () =>
    (JSON.parse(localStorage.getItem(STORE) ?? '{}') as { queue?: Record<string, unknown>[] })
      .queue ?? [];

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('bazarpro:checkout:camera-enabled', 'true');
    resetOfflineCheckout();
    vi.clearAllMocks();
    localStorage.setItem(OFFLINE_FLAG_KEY, '1');
    Object.assign(sumUp, {
      available: false,
      loggedIn: null,
      mode: 'device',
      connected: undefined,
      mayConnect: false,
    });
    sellProducts.mockReset();
    vi.mocked(useMutation).mockReturnValue(
      sellProducts as unknown as ReturnType<typeof useMutation>
    );
    vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) => {
      if (args === 'skip') return undefined;
      const name = getFunctionName(query as FunctionReference<'query'>);
      if (name === 'purchases.getCheckoutItem') {
        return ITEMS[(args as { productId: string }).productId] ?? null;
      }
      return NO_OFFERS;
    }) as typeof useQuery);
    apiClient.query.mockReset().mockResolvedValue(copy);
    apiClient.mutation.mockReset().mockResolvedValue([]);
  });

  it('confirms mandatory proofs offline without requiring an email', async () => {
    localStorage.setItem(STORE, JSON.stringify({ snapshot: copy, queue: [] }));
    vi.mocked(useConnected).mockReturnValue(false);
    const event = { features: { purchaseProofs: { mode: 'all', categories: [] } } };
    vi.mocked(useQuery).mockImplementation(((query: unknown) =>
      getFunctionName(query) === 'events.getEvent' ? event : NO_OFFERS) as typeof useQuery);
    renderPage();
    await screen.findByText('Offline', {}, { timeout: 3000 });
    scan('jack');
    fireEvent.click(received());
    fireEvent.click(finish());
    expect(queue()).toEqual([]);
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Verkauf abschließen' })
    );
    await screen.findByText(/offline gespeichert/);
    expect(queue()[0].proofs).toEqual([{ productId: 'jacke0000000000000001' }]);
  });

  it.each([
    ['with its code', { code: '4711' }, /4,50 € vereinbart \(Code 4711\)/],
    ['from a copy without codes', {}, /4,50 € vereinbart\. Ist/],
  ])('asks for the buyer of an agreed price offline, %s (#474)', async (_, extra, question) => {
    const offer = { _id: 'o1', amount: 4.5, buyerName: 'Erika', status: 'accepted', createdAt: 0 };
    const items = [{ ...copy.items[0], offers: [{ ...offer, ...extra }] }];
    localStorage.setItem(STORE, JSON.stringify({ snapshot: { ...copy, items }, queue: [] }));
    vi.mocked(useConnected).mockReturnValue(false);
    renderPage();
    await screen.findByText('Offline', {}, { timeout: 3000 });
    scan('jack');
    expect(screen.getByTestId('checkout-claim')).toHaveTextContent(question);
    expect(received()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Ja, 4,50 €' }));
    fireEvent.click(received());
    fireEvent.click(finish());
    await screen.findByText(/offline gespeichert/);
    expect(queue()[0].items).toEqual([
      expect.objectContaining({ paid: 4.5, priceSource: 'offer', offerId: 'o1' }),
    ]);
  });

  it('sells from the copy on the device and queues the sale', async () => {
    localStorage.setItem(STORE, JSON.stringify({ snapshot: copy, queue: [] }));
    vi.mocked(useConnected).mockReturnValue(false);
    renderPage();

    expect(await screen.findByText('Offline', {}, { timeout: 3000 })).toBeInTheDocument();
    scan('jack');
    scan('buch');
    const lines = screen.getAllByTestId('checkout-line');
    expect(within(lines[1]).getByText('Haken 12')).toBeInTheDocument();
    expect(within(lines[0]).getByText('Bereits verkauft.')).toBeInTheDocument();
    fireEvent.click(within(lines[0]).getByRole('button', { name: 'Aus dem Warenkorb' }));
    // Not in the copy: not part of this bazaar
    scan('hose');
    expect(
      within(screen.getAllByTestId('checkout-line')[0]).getByText('Gehört nicht zu diesem Basar.')
    ).toBeInTheDocument();
    fireEvent.click(
      within(screen.getAllByTestId('checkout-line')[0]).getByRole('button', {
        name: 'Aus dem Warenkorb',
      })
    );

    fireEvent.click(received());
    fireEvent.click(finish());

    expect(await screen.findByText(/offline gespeichert/)).toBeInTheDocument();
    expect(sellProducts).not.toHaveBeenCalled();
    expect(queue()).toEqual([
      expect.objectContaining({
        deskSaleId: expect.any(String),
        items: [
          {
            eventProductId: 'ep1',
            productId: 'jacke0000000000000001',
            title: 'Jacke',
            paid: 9,
            priceSource: 'list',
          },
        ],
      }),
    ]);
    expect(screen.getByRole('link', { name: '1 Verkauf ausstehend' })).toHaveAttribute(
      'href',
      '/events/view/evt1/products#pending-changes'
    );
    expect(screen.getByLabelText('Artikel-Code')).not.toHaveFocus();

    // Scanned again at this desk: sold
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5000);
    scan('jack');
    now.mockRestore();
    expect(screen.getByText('Bereits verkauft.')).toBeInTheDocument();
  });

  it('queues a sale whose online reply never came, with the same ID', async () => {
    vi.mocked(useConnected).mockReturnValue(true);
    sellProducts.mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();
    expect(await screen.findByText(/Offline bereit/)).toBeInTheDocument();

    scan('jack');
    fireEvent.click(received());
    fireEvent.click(finish());

    expect(await screen.findByText(/offline gespeichert/)).toBeInTheDocument();
    const sent = sellProducts.mock.calls[0][0] as { deskSaleId: string };
    expect(queue().map((sale) => sale.deskSaleId)).toEqual([sent.deskSaleId]);
  });

  it('recovers the QR code by sale ID when only the online reply was lost', async () => {
    vi.mocked(useConnected).mockReturnValue(true);
    const query = vi.mocked(useQuery).getMockImplementation()!;
    const event = { features: { purchaseProofs: { mode: 'all', categories: [] } } };
    vi.mocked(useQuery).mockImplementation(((fn: unknown, args: unknown) =>
      getFunctionName(fn) === 'events.getEvent'
        ? event
        : (query as (q: unknown, a: unknown) => unknown)(fn, args)) as typeof useQuery);
    sellProducts
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce('secret');
    apiClient.mutation.mockImplementation((async (
      _: unknown,
      { sales }: { sales: { deskSaleId: string }[] }
    ) =>
      sales.map(({ deskSaleId }) => ({ deskSaleId, bookedNow: false, conflicts: [] }))) as never);
    renderPage();
    await screen.findByText(/Offline bereit/);
    scan('jack');
    fireEvent.click(received());
    fireEvent.click(finish());
    fireEvent.click(await screen.findByText('Kaufnachweise nach dem Abgleich'));
    fireEvent.click(screen.getByRole('button', { name: /· Jacke/ }));
    fireEvent.click(await screen.findByText('QR-Code für Käufer'));
    expect(screen.getByLabelText('QR-Code')).toBeInTheDocument();
    expect(sellProducts).toHaveBeenLastCalledWith({
      eventId: 'evt1',
      deskSaleId: sellProducts.mock.calls[0][0].deskSaleId,
    });
    expect(localStorage.getItem(STORE)).not.toContain('secret');
  });

  it('books a sale with a lost reply at once while the connection is up', async () => {
    vi.mocked(useConnected).mockReturnValue(true);
    sellProducts.mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();
    expect(await screen.findByText(/Offline bereit/)).toBeInTheDocument();
    // The backend answers again: every sale it is sent is booked
    apiClient.mutation.mockImplementation((async (
      _: unknown,
      args?: { sales?: { deskSaleId: string }[] }
    ) =>
      (args?.sales ?? []).map((sale) => ({
        deskSaleId: sale.deskSaleId,
        bookedNow: true,
        conflicts: [],
      }))) as never);

    scan('jack');
    fireEvent.click(received());
    fireEvent.click(finish());

    expect(await screen.findByText(/offline gespeichert/)).toBeInTheDocument();
    const sent = sellProducts.mock.calls[0][0] as { deskSaleId: string };
    // Not after the 30-second retry
    await waitFor(() =>
      expect(apiClient.mutation).toHaveBeenCalledWith(expect.anything(), {
        eventId: 'evt1',
        sales: [expect.objectContaining({ deskSaleId: sent.deskSaleId })],
      })
    );
    await waitFor(() => expect(queue()).toEqual([]));
  });

  it('still sends offline sales of a helper who lost the cash desk, and shows them', async () => {
    permissions.sale = false;
    const sale = {
      deskSaleId: 'sale1',
      soldAt: Date.now(),
      items: [
        {
          eventProductId: 'ep1',
          productId: 'jacke0000000000000001',
          title: 'Jacke',
          paid: 9,
          priceSource: 'list',
        },
      ],
    };
    localStorage.setItem(STORE, JSON.stringify({ snapshot: copy, queue: [sale] }));
    vi.mocked(useConnected).mockReturnValue(true);
    apiClient.mutation.mockRejectedValue(
      new ApiError(403, {
        code: 'helper.sale',
        message:
          'Die Kasse hat dir der Veranstalter nicht freigegeben. Frag ihn, wenn du das übernehmen sollst.',
      })
    );
    try {
      renderPage();
      await waitFor(() =>
        expect(apiClient.mutation).toHaveBeenCalledWith(expect.anything(), {
          eventId: 'evt1',
          sales: [expect.objectContaining({ deskSaleId: 'sale1' })],
        })
      );
      expect(await screen.findByText('1 Verkauf wartet aufs Nachbuchen.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
      expect(queue()).toHaveLength(1);
    } finally {
      permissions.sale = true;
    }
  });

  it('without internet records a card payment by hand, as SumUp cannot charge', async () => {
    localStorage.setItem(STORE, JSON.stringify({ snapshot: copy, queue: [] }));
    vi.mocked(useConnected).mockReturnValue(false);
    takeCards();
    Object.assign(sumUp, { available: true, loggedIn: true });
    renderPage();
    expect(await screen.findByText('Offline', {}, { timeout: 3000 })).toBeInTheDocument();
    scan('jack');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    expect(screen.getByRole('checkbox', { name: '9,00 € mit Karte bezahlt' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mit Karte kassieren' })).not.toBeInTheDocument();
  });

  it('queues a charged card sale the backend refuses, so the rest is booked', async () => {
    vi.mocked(useConnected).mockReturnValue(true);
    takeCards();
    Object.assign(sumUp, { available: true, loggedIn: true });
    sumUp.charge.mockResolvedValue({ status: 'successful', transactionCode: 'TEENSK4W2K' });
    sellProducts.mockRejectedValue(
      new ApiError(400, { code: 'product.notForSale', message: 'Nicht verkäuflich' })
    );
    renderPage();
    expect(await screen.findByText(/Offline bereit/)).toBeInTheDocument();

    scan('jack');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    const charge = screen.getByRole('button', { name: 'Mit Karte kassieren' });
    await waitFor(() => expect(charge).toBeEnabled());
    fireEvent.click(charge);

    await waitFor(() => expect(toast.warning).toHaveBeenCalled());
    expect(queue()).toEqual([
      expect.objectContaining({ paymentMethod: 'card', cardTransactionCode: 'TEENSK4W2K' }),
    ]);
  });

  it('shows a client error instead of queueing the sale', async () => {
    vi.mocked(useConnected).mockReturnValue(true);
    sellProducts.mockRejectedValue(
      new TypeError("Cannot read properties of undefined (reading 'total')")
    );
    renderPage();
    expect(await screen.findByText(/Offline bereit/)).toBeInTheDocument();

    scan('jack');
    fireEvent.click(received());
    fireEvent.click(finish());

    await waitFor(() => expect(sellProducts).toHaveBeenCalled());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.queryByText(/offline gespeichert/)).not.toBeInTheDocument();
    expect(queue()).toEqual([]);
  });
});

describe('productIdFromCode', () => {
  it('reads the id from a label URL or a typed id', () => {
    expect(productIdFromCode('https://basar.de/products/view/abc123def456ghi789')).toBe(
      'abc123def456ghi789'
    );
    expect(productIdFromCode(' abc123def456ghi789 ')).toBe('abc123def456ghi789');
    expect(productIdFromCode('bazarpro://user/token')).toBeNull();
    expect(productIdFromCode('12')).toBeNull();
  });
});

describe('CheckoutPage with a SumUp Solo (browser)', () => {
  const SOLO = { id: 'rdr_1', name: 'Kasse 1', status: 'paired' as const, online: true };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('bazarpro:checkout:camera-enabled', 'true');
    resetOfflineCheckout();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    permissions.sale = true;
    Object.assign(sumUp, { available: false, loggedIn: null, mode: 'device' });
    Object.assign(solo, {
      oauth: true,
      connected: true,
      mayConnect: false,
      readers: [SOLO],
      mayPair: false,
      error: null,
      busy: false,
      reader: SOLO,
      ready: true,
      paying: false,
    });
    sellProducts.mockResolvedValue({ purchaseIds: ['p1'], total: 9 });
    vi.mocked(useMutation).mockReturnValue(
      sellProducts as unknown as ReturnType<typeof useMutation>
    );
    vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) => {
      if (args === 'skip') return undefined;
      const name = getFunctionName(query as FunctionReference<'query'>);
      if (name === 'events.getEvent') {
        return { title: 'Kinderbasar', features: { cardPayments: true } };
      }
      if (name === 'purchases.getCheckoutItem') {
        return ITEMS[(args as { productId: string }).productId] ?? null;
      }
      return NO_OFFERS;
    }) as typeof useQuery);
  });

  it('lets the desk choose between several Solos', () => {
    const second = { id: 'rdr_2', name: 'Kasse 2', status: 'paired' as const, online: false };
    Object.assign(solo, { readers: [SOLO, second] });
    renderPage();
    scan('jack');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'SumUp Solo' }), {
      target: { value: 'rdr_2' },
    });
    expect(solo.choose).toHaveBeenCalledWith('rdr_2');
  });

  it('charges the card on the Solo and books the sale with SumUp’s code', async () => {
    solo.charge.mockResolvedValue({ status: 'successful', transactionCode: 'TCODE77' });
    renderPage();
    scan('jack');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    expect(soloEnabled.last).toBe(true);
    expect(screen.getByText('Kasse 1')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /bezahlt/ })).not.toBeInTheDocument();
    const charge = screen.getByRole('button', { name: 'Mit Karte kassieren' });
    await waitFor(() => expect(charge).toBeEnabled());
    fireEvent.click(charge);

    await waitFor(() =>
      expect(sellProducts).toHaveBeenCalledWith(
        expect.objectContaining({ paymentMethod: 'card', cardTransactionCode: 'TCODE77' })
      )
    );
    const { deskSaleId } = sellProducts.mock.calls[0][0] as { deskSaleId: string };
    expect(solo.charge).toHaveBeenCalledWith({ total: 9, foreignTransactionId: deskSaleId });
    expect(sumUp.charge).not.toHaveBeenCalled();
  });

  it('shows the running payment with a way to stop it on the Solo', () => {
    Object.assign(solo, { paying: true });
    renderPage();
    scan('jack');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    expect(screen.getByText(/Bitte am Kasse 1 mit Karte oder Handy bezahlen/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(solo.cancel).toHaveBeenCalled();
  });

  it('without a paired Solo the card is recorded by hand, and the organizer pairs one in the settings', () => {
    Object.assign(solo, { readers: [], reader: undefined, ready: false });
    const { unmount } = renderPage();
    scan('jack');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    expect(screen.getByText(/noch keinen SumUp Solo gekoppelt/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '9,00 € mit Karte bezahlt' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Einstellungen' })).not.toBeInTheDocument();
    unmount();

    // Pairing is not done at the desk: the organizer gets the way to the settings
    Object.assign(solo, { mayPair: true });
    renderPage();
    scan('jack');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    expect(screen.queryByRole('button', { name: 'Koppeln' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Einstellungen' })).toBeInTheDocument();
  });

  it('tells what keeps the Solo from charging, e.g. a connection without its scopes', () => {
    Object.assign(solo, {
      readers: null,
      reader: undefined,
      ready: false,
      error: new ApiError(403, { code: 'sumup.reconnect', message: '' }),
    });
    renderPage();
    scan('jack');
    fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
    expect(screen.getByText(/verbinde es neu/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(solo.refresh).toHaveBeenCalled();
  });
});
