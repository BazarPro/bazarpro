import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../lib/api/functions';
import type { FunctionReference, Id } from '../../lib/api/types';
import { labelUrl } from '../../lib/qrCode';
import { TRAINING_ITEMS } from '../../lib/trainingLabels';
import { TeamScanner } from './TeamScanner';

const state = vi.hoisted(() => ({
  scan: (() => {}) as (code: string) => void,
  products: [] as { _id: string; status: string; vendorId?: string }[],
  run: vi.fn(),
  query: vi.fn(),
  permissions: ['intake', 'sale'],
  event: {} as object,
  donate: vi.fn(),
}));
vi.mock('../../lib/api/react', () => ({
  useApiClient: () => ({ query: state.query }),
  useMutation: (ref: FunctionReference<'mutation'>) =>
    getFunctionName(ref) === 'donations.confirm' ? state.donate : vi.fn(),
  useQuery: (ref: FunctionReference<'query'>) =>
    ({
      'events.getEvent': { _id: 'e1', endDate: Date.now() + 3_600_000, ...state.event },
      'eventRoles.getVendorsForEvent': [
        { _id: 'v1', name: 'Erika Muster', sellerNumber: 7, detailsRecorded: true },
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
  useOfflineIntake: () => ({ run: state.run, offline: false }),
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

  it('offers a helper without the right nothing but the status', async () => {
    state.permissions = [];
    renderScanner();
    state.scan(label(3));
    expect(await screen.findByText('Artikel 3')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /annehmen/i })).toBeNull();
  });

  it('says what a label of the cash desk training is, without asking the backend', () => {
    renderScanner();
    state.scan(labelUrl(TRAINING_ITEMS[0].id));
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/^Das ist ein Testetikett/));
    expect(state.query).not.toHaveBeenCalled();
  });

  it('reports a label of another bazaar', async () => {
    renderScanner();
    state.scan(label(99));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.queryByTestId('scanned-item')).toBeNull();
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
      fireEvent.click(await screen.findByRole('button', { name: 'Als Spende einsortiert' }));
      await waitFor(() =>
        expect(state.donate).toHaveBeenCalledWith({ eventId: 'e1', productIds: [id(1)] })
      );
      expect(screen.getByText('Für: Kleiderkammer')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Zurückgeben' })).toBeNull();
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
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining('gehört zu niemandem bei diesem Basar')
      )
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
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(onSeller).not.toHaveBeenCalled();

    state.query.mockResolvedValue({ _id: 'v2', name: 'Paul Beispiel' });
    state.scan('bazarpro://user/token456');
    await waitFor(() => expect(onSeller).toHaveBeenCalledWith('v2'));
  });
});
