import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../lib/api/functions';
import type { FunctionReference, Id } from '../../lib/api/types';
import { labelUrl } from '../../lib/qrCode';
import { TRAINING_ITEMS } from '../../lib/trainingLabels';
import { TeamScanner } from './TeamScanner';

const state = vi.hoisted(() => ({
  scan: (() => {}) as (code: string) => void,
  products: [] as { _id: string; status: string; vendorId?: string; reserved?: boolean }[],
  run: vi.fn(),
  query: vi.fn(),
  permissions: ['intake', 'sale'],
  event: {} as object,
  donate: vi.fn(),
  undoDonation: vi.fn(),
  setMissing: vi.fn(),
  blocked: false,
  findBookings: vi.fn(),
  vendor: {} as object,
}));
vi.mock('../../lib/api/react', () => ({
  useApiClient: () => ({ query: state.query }),
  useMutation: (ref: FunctionReference<'mutation'>) =>
    ({
      'donations.confirm': state.donate,
      'donations.undo': state.undoDonation,
      'eventProducts.setMissing': state.setMissing,
    })[getFunctionName(ref)] ?? vi.fn(),
  useConnected: () => true,
  useQueryResult: (ref: FunctionReference<'query'>, args: unknown) =>
    getFunctionName(ref) === 'slots.find'
      ? { value: state.findBookings(args), failed: false }
      : { value: { allow_undo_inventory_actions: true }, loading: false },
  useQuery: (ref: FunctionReference<'query'>) =>
    ({
      'events.getEvent': { _id: 'e1', endDate: Date.now() + 3_600_000, ...state.event },
      'eventRoles.getVendorsForEvent': [
        {
          _id: 'v1',
          name: 'Erika Muster',
          sellerNumber: 7,
          detailsRecorded: true,
          ...state.vendor,
        },
        { _id: 'v2', name: 'Paul Beispiel', sellerNumber: 8 },
      ],
      'eventProducts.getProductsForEventManagement': state.products,
      'eventLocationCategories.listForEvent': [{ _id: 'l1', label: 'Tisch 1' }],
    })[getFunctionName(ref)],
}));
vi.mock('../../hooks/useEventAccess', () => ({
  useEventAccess: () => ({ can: (p: string) => state.permissions.includes(p) }),
}));
vi.mock('../../lib/pendingChanges', () => ({
  usePendingChanges: () => ({ sold: new Set() }),
}));
vi.mock('../../lib/offlineActions', () => ({
  useOfflineIntake: () => ({ run: state.run, offline: false, blocked: state.blocked }),
}));
vi.mock('../ui/StorageImage', () => ({ StorageImage: () => null }));
vi.mock('../ui/QRCodeScanner', () => ({
  QRCodeScanner: ({ onScanSuccess }: { onScanSuccess: (code: string) => void }) => {
    state.scan = onScanSuccess;
    return <p>camera</p>;
  },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const label = (n: number) => `https://bazarpro.de/products/view/${id(n)}`;

function CurrentPath() {
  const { pathname, state } = useLocation();
  return <output data-testid="path">{`${pathname} ${JSON.stringify(state)}`}</output>;
}

const onOpenChange = vi.fn();
const renderScanner = () =>
  render(
    <MemoryRouter initialEntries={['/events/view/e1/overview']}>
      <TeamScanner eventId={'e1' as Id<'events'>} open onOpenChange={onOpenChange} />
      <CurrentPath />
    </MemoryRouter>
  );

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  state.permissions = ['intake', 'sale'];
  state.event = {};
  state.vendor = {};
  state.blocked = false;
  state.run.mockResolvedValue({ queued: false });
  state.query.mockResolvedValue(null);
  state.products = Array.from({ length: 10 }, (_, n) => ({
    _id: id(n),
    eventProductId: `ep${n}`,
    vendorId: 'v1',
    title: `Artikel ${n}`,
    price: 5,
    images: [],
    status: 'announced',
  }));
});

describe('TeamScanner (#412)', () => {
  it('shows the reservation behind the code of a visitor', async () => {
    const start = Date.parse('2099-10-10T10:00+02:00');
    state.findBookings.mockReturnValue([
      {
        _id: 'b1',
        slotId: 's1',
        purpose: 'entry',
        name: 'Mia Beck',
        places: 2,
        start,
        end: start + 1_800_000,
      },
    ]);
    renderScanner();
    state.scan('slot:AB23CD');
    const card = await screen.findByTestId('scanned-entry');
    expect(within(card).getByText('Mia Beck')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Mia Beck ist da' })).toBeEnabled();
    expect(state.findBookings).toHaveBeenCalledWith({ eventId: 'e1', text: 'AB23CD' });
    // The next label takes its place
    state.scan(label(1));
    expect(await screen.findByTestId('scanned-item')).toBeInTheDocument();
    expect(screen.queryByTestId('scanned-entry')).toBeNull();
  });

  it('accepts ten labels one after the other, with the camera still open', async () => {
    renderScanner();
    for (let n = 0; n < 10; n += 1) {
      state.scan(label(n));
      expect(await screen.findByText(`Artikel ${n}`)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /annehmen/i }));
      expect(await screen.findByText(/^Angenommen\./)).toBeInTheDocument();
      expect(screen.getByText('camera')).toBeInTheDocument();
    }
    expect(state.run).toHaveBeenCalledTimes(10);
    expect(state.run.mock.calls.map(([action]) => action.args.eventProductId)).toEqual(
      Array.from({ length: 10 }, (_, n) => `ep${n}`)
    );
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('path')).toHaveTextContent('/events/view/e1/overview');
  });

  it('says that an acceptance waits on the device while offline', async () => {
    state.run.mockResolvedValue({ queued: true });
    renderScanner();
    state.scan(label(1));
    fireEvent.click(await screen.findByRole('button', { name: /annehmen/i }));
    expect(await screen.findByText(/offline gespeichert/)).toBeInTheDocument();
  });

  it('takes an item on sale to the cash desk', async () => {
    state.products[2].status = 'available';
    renderScanner();
    state.scan(label(2));
    fireEvent.click(await screen.findByRole('button', { name: 'Zur Kasse' }));
    expect(screen.getByTestId('path')).toHaveTextContent('/events/view/e1/checkout');
    expect(screen.getByTestId('path')).toHaveTextContent(id(2));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('says that an item is reserved (#462)', async () => {
    Object.assign(state.products[2], { status: 'available', reserved: true });
    state.products[4].status = 'available';
    renderScanner();
    state.scan(label(2));
    expect(await screen.findByText(/ · Reserviert/)).toBeInTheDocument();
    state.scan(label(4));
    expect(await screen.findByText('Artikel 4')).toBeInTheDocument();
    expect(screen.queryByText(/Reserviert/)).toBeNull();
  });

  it('offers a helper without the right nothing but the status', async () => {
    state.permissions = [];
    renderScanner();
    state.scan(label(3));
    expect(await screen.findByText('Artikel 3')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /annehmen/i })).toBeNull();
  });

  it('says what a label of the cash desk training is, without asking the backend', async () => {
    renderScanner();
    state.scan(labelUrl(TRAINING_ITEMS[0].id));
    expect(await screen.findByRole('alert')).toHaveTextContent(/^Das ist ein Testetikett/);
    expect(state.query).not.toHaveBeenCalled();
  });

  it('reports a label of another bazaar in place of the item before (#495)', async () => {
    renderScanner();
    state.scan(label(1));
    expect(await screen.findByText('Artikel 1')).toBeInTheDocument();
    state.scan(label(99));
    // Inside the dialog, where the team looks
    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByRole('alert')).toHaveTextContent('nicht zugeordnet');
    expect(screen.queryByTestId('scanned-item')).toBeNull();
    state.scan(label(2));
    expect(await screen.findByText('Artikel 2')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says that an item was taken in before (#495)', async () => {
    state.products[4].status = 'available';
    renderScanner();
    state.scan(label(4));
    expect(await screen.findByText('Schon angenommen')).toBeInTheDocument();
  });

  it('takes an acceptance back right after it (#469)', async () => {
    renderScanner();
    state.scan(label(1));
    fireEvent.click(await screen.findByRole('button', { name: /annehmen/i }));
    await screen.findByText(/^Angenommen\./);
    state.products = state.products.map((product, n) =>
      n === 1 ? { ...product, status: 'available' } : product
    );
    // Any change draws the live list again
    fireEvent.change(screen.getByLabelText('Manuell'), { target: { value: 'x' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Rückgängig' }));
    await waitFor(() =>
      expect(state.run.mock.lastCall?.[0].args).toEqual({
        eventProductId: 'ep1',
        status: 'announced',
      })
    );
  });

  it('asks once before taking in days before the drop-off (#490)', async () => {
    const day = 24 * 3_600_000;
    state.event = {
      startDate: Date.now() + 40 * day,
      endDate: Date.now() + 41 * day,
      sellerLogistics: { dropoffStart: Date.now() + 39 * day },
    };
    renderScanner();
    state.scan(label(1));
    fireEvent.click(await screen.findByRole('button', { name: 'Annehmen' }));
    expect(await screen.findByText('Liegt dir der Artikel schon vor?')).toBeInTheDocument();
    expect(screen.getByText(/Die Abgabe beginnt erst am/)).toBeInTheDocument();
    expect(state.run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ja, annehmen' }));
    await waitFor(() => expect(state.run).toHaveBeenCalledTimes(1));
    state.scan(label(2));
    expect(await screen.findByText('Artikel 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Annehmen' }));
    await waitFor(() => expect(state.run).toHaveBeenCalledTimes(2));
  });

  it('locks the acceptance without a connection in the browser (#492)', async () => {
    state.blocked = true;
    renderScanner();
    state.scan(label(1));
    expect(await screen.findByRole('button', { name: 'Annehmen' })).toBeDisabled();
    expect(screen.getByTestId('intake-offline')).toHaveTextContent('installierten App');
  });

  it('waits for the address of a seller without an account (#473)', async () => {
    state.event = { features: { fixedSellerData: true } };
    state.vendor = { managedByEventId: 'e1', detailsRecorded: false, firstName: 'Erika' };
    renderScanner();
    state.scan(label(1));
    expect(await screen.findByRole('button', { name: 'Annehmen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Anschrift eintragen' })).toBeEnabled();
  });

  describe('after any bazaar (#468)', () => {
    beforeEach(() => {
      state.permissions = ['return', 'sale'];
      state.event = { endDate: Date.now() - 1000 };
    });

    it.each([
      ['still on sale', { status: 'available' }],
      ['returned by the cron only', { status: 'returned', autoReturnedAt: 1 }],
    ])('gives back an item %s, without donations', async (_, item) => {
      Object.assign(state.products[2], item);
      renderScanner();
      state.scan(label(2));
      expect(await screen.findByText('Nicht verkauft: geht zurück')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Zurückgeben' }));
      await waitFor(() =>
        expect(state.run.mock.calls[0][0].args).toEqual({
          eventProductId: 'ep2',
          status: 'returned',
        })
      );
    });

    it('does not offer it again once somebody handed it back', async () => {
      state.products[2].status = 'returned';
      renderScanner();
      state.scan(label(2));
      expect(await screen.findByText('Zurückgegeben')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Zurückgeben' })).toBeNull();
    });

    it('tells that an item nobody found is there after all (#495)', async () => {
      Object.assign(state.products[2], { status: 'available', missing: true });
      renderScanner();
      state.scan(label(2));
      fireEvent.click(await screen.findByRole('button', { name: 'Gefunden' }));
      await waitFor(() =>
        expect(state.setMissing).toHaveBeenCalledWith({ eventProductId: 'ep2', missing: false })
      );
    });
  });

  describe('sorting back after a bazaar with donations (#423)', () => {
    beforeEach(() => {
      state.permissions = ['return', 'sale'];
      state.event = {
        endDate: Date.now() - 1000,
        features: { donations: true, donationPurpose: 'Kleiderkammer' },
      };
      for (const product of state.products) product.status = 'available';
    });

    it('confirms a released item as donated', async () => {
      Object.assign(state.products[1], { donationReleased: true });
      renderScanner();
      state.scan(label(1));
      fireEvent.click(await screen.findByRole('button', { name: 'Als Spende behalten' }));
      await waitFor(() =>
        expect(state.donate).toHaveBeenCalledWith({ eventId: 'e1', productIds: [id(1)] })
      );
      expect(screen.getByText('Für: Kleiderkammer')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Zurückgeben' })).toBeNull();
    });

    it('takes a donation back on the same card (#495)', async () => {
      state.products[1].status = 'donated';
      renderScanner();
      state.scan(label(1));
      expect(await screen.findByText('Gespendet')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Rückgängig' }));
      await waitFor(() =>
        expect(state.undoDonation).toHaveBeenCalledWith({ eventProductId: 'ep1' })
      );
    });

    it('sends every other item back', async () => {
      renderScanner();
      state.scan(label(2));
      fireEvent.click(await screen.findByRole('button', { name: 'Zurückgeben' }));
      expect(screen.getByText('Nicht freigegeben: geht zurück')).toBeInTheDocument();
      await waitFor(() =>
        expect(state.run.mock.calls[0][0].args).toEqual({
          eventProductId: 'ep2',
          status: 'returned',
        })
      );
      expect(state.donate).not.toHaveBeenCalled();
    });
  });
});

describe('TeamScanner finding a seller (#434)', () => {
  const onSeller = vi.fn();
  const renderFinder = () =>
    render(
      <MemoryRouter initialEntries={['/events/view/e1/sellers']}>
        <TeamScanner
          eventId={'e1' as Id<'events'>}
          open
          onOpenChange={onOpenChange}
          onSeller={onSeller}
        />
        <CurrentPath />
      </MemoryRouter>
    );

  it('finds the same seller by any of their labels and does nothing with the item', async () => {
    for (const n of [0, 4]) {
      const { unmount } = renderFinder();
      state.scan(label(n));
      await waitFor(() => expect(onSeller).toHaveBeenLastCalledWith('v1'));
      expect(screen.queryByTestId('scanned-item')).toBeNull();
      unmount();
    }
    expect(onSeller).toHaveBeenCalledTimes(2);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(state.run).not.toHaveBeenCalled();
  });

  it('asks the backend for a label it has not loaded', async () => {
    state.query.mockResolvedValue({ productId: id(50), sellerId: 'v2' });
    renderFinder();
    state.scan(label(50));
    await waitFor(() => expect(onSeller).toHaveBeenCalledWith('v2'));
  });

  it('says so for a label of another bazaar, and goes on scanning', async () => {
    renderFinder();
    state.scan(label(99));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'gehört zu niemandem bei diesem Basar'
    );
    expect(onSeller).not.toHaveBeenCalled();
    expect(screen.getByText('camera')).toBeInTheDocument();
    state.scan(label(1));
    await waitFor(() => expect(onSeller).toHaveBeenCalledWith('v1'));
  });

  it('opens nobody for the ID of a seller who is not at this bazaar', async () => {
    state.query.mockResolvedValue({ _id: 'elsewhere', name: 'Fremd' });
    renderFinder();
    state.scan('bazarpro://user/token123');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(onSeller).not.toHaveBeenCalled();

    state.query.mockResolvedValue({ _id: 'v2', name: 'Paul Beispiel' });
    state.scan('bazarpro://user/token456');
    await waitFor(() => expect(onSeller).toHaveBeenCalledWith('v2'));
  });
});
