import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiClient } from './api/client';
import { setDeviceOwner } from './deviceFiles';
import { getFunctionName } from './api/functions';
import {
  OFFLINE_FLAG_KEY,
  downloadSnapshot,
  enqueueSale,
  flushQueue,
  isOfflineCheckoutAvailable,
  loadOfflineState,
  lookupOffline,
  reservationsInCopy,
  resetOfflineCheckout,
  type CheckoutSnapshot,
  type OfflineSale,
} from './offlineCheckout';

const item = (id: string, status: 'available' | 'sold' = 'available') =>
  ({
    eventProductId: `ep-${id}`,
    productId: id,
    title: `Artikel ${id}`,
    image: null,
    status,
    price: 10,
    discountPercent: undefined,
    listPrice: 10,
    minimumPrice: undefined,
    sellerPaidOut: false,
    attributes: [],
    offers: [],
  }) as unknown as CheckoutSnapshot['items'][number];

const snapshot = (...ids: string[]): CheckoutSnapshot => ({
  takenAt: 1_000,
  items: ids.map((id) => item(id)),
});

const sale = (id: string, ...products: string[]): OfflineSale =>
  ({
    deskSaleId: id,
    soldAt: 2_000,
    items: products.map((product) => ({
      eventProductId: `ep-${product}`,
      productId: product,
      title: `Artikel ${product}`,
      paid: 10,
      priceSource: 'list',
    })),
  }) as OfflineSale;

function fakeClient(handlers: {
  query?: (name: string, args: unknown) => unknown;
  mutation?: (name: string, args: unknown) => unknown;
}) {
  return {
    query: vi.fn(async (fn: unknown, args: unknown) => handlers.query?.(getFunctionName(fn), args)),
    mutation: vi.fn(async (fn: unknown, args: unknown) =>
      handlers.mutation?.(getFunctionName(fn), args)
    ),
  } as unknown as ApiClient & {
    query: ReturnType<typeof vi.fn>;
    mutation: ReturnType<typeof vi.fn>;
  };
}

/** The backend books every sale it gets; `conflicts` per sale ID */
const bookAll =
  (conflicts: Record<string, string[]> = {}) =>
  (_: string, args: unknown) =>
    (args as { sales: OfflineSale[] }).sales.map((s) => ({
      deskSaleId: s.deskSaleId,
      bookedNow: true,
      purchaseIds: [],
      conflicts: conflicts[s.deskSaleId] ?? [],
    }));

describe('offline cash desk', () => {
  beforeEach(() => {
    localStorage.clear();
    resetOfflineCheckout();
  });

  it('is only available in the app, or in the browser with the test flag', () => {
    expect(isOfflineCheckoutAvailable()).toBe(false);
    localStorage.setItem(OFFLINE_FLAG_KEY, '1');
    expect(isOfflineCheckoutAvailable()).toBe(true);
  });

  it('never publishes a failed copy or a sale the device could not store', async () => {
    const client = fakeClient({ query: () => snapshot('a', 'b') });
    const write = vi.spyOn(Storage.prototype, 'setItem');
    const fail = () => {
      throw new Error('full');
    };
    try {
      write.mockImplementationOnce(fail);
      await expect(downloadSnapshot(client, 'evt')).rejects.toThrow('full');
      expect((await loadOfflineState('evt')).snapshot).toBeNull();
      await downloadSnapshot(client, 'evt');
      write.mockImplementationOnce(fail);
      await expect(enqueueSale('evt', sale('failed', 'a'))).rejects.toThrow('full');
      await enqueueSale('evt', sale('ok', 'b'));
      const saved = await loadOfflineState('evt');
      expect(saved.queue.map((s) => s.deskSaleId)).toEqual(['ok']);
      expect(lookupOffline(saved.snapshot, 'a')?.status).toBe('available');
    } finally {
      write.mockRestore();
    }
  });

  it('finds a scanned product in the copy of the items', async () => {
    const client = fakeClient({ query: () => snapshot('a', 'b') });
    await downloadSnapshot(client, 'evt');
    const { snapshot: copy } = await loadOfflineState('evt');
    expect(lookupOffline(copy, 'b')?.eventProductId).toBe('ep-b');
    expect(lookupOffline(copy, 'x')).toBeNull();
    expect(lookupOffline(null, 'a')).toBeNull();
  });

  it('keeps sales on the device and marks their items sold, also in a new copy', async () => {
    const client = fakeClient({ query: () => snapshot('a', 'b') });
    await downloadSnapshot(client, 'evt');
    await enqueueSale('evt', sale('s1', 'a'));
    // The same sale twice (a double click) is queued once
    await enqueueSale('evt', sale('s1', 'a'));

    let state = await loadOfflineState('evt');
    expect(state.queue).toHaveLength(1);
    expect(lookupOffline(state.snapshot, 'a')?.status).toBe('sold');
    expect(lookupOffline(state.snapshot, 'b')?.status).toBe('available');

    // Still there after a restart of the app
    resetOfflineCheckout();
    state = await loadOfflineState('evt');
    expect(state.queue.map((s) => s.deskSaleId)).toEqual(['s1']);

    // A fresh copy from the backend does not know the queued sale yet
    await downloadSnapshot(client, 'evt');
    state = await loadOfflineState('evt');
    expect(lookupOffline(state.snapshot, 'a')?.status).toBe('sold');
  });

  it('knows the reservations of the copy, and frees what a pickup left behind', async () => {
    const held = (id: string, reservation: object) => ({
      ...item(id),
      reservation: { _id: 'r1', number: 7, name: 'Erika', until: 5_000, ...reservation },
    });
    const copy = {
      takenAt: 1_000,
      items: [
        held('a', {}),
        held('b', {}),
        held('c', { _id: 'r2', number: 3 }),
        // Not confirmed yet: nobody can call it up
        held('d', { _id: 'r3', number: undefined }),
      ],
    } as unknown as CheckoutSnapshot;
    await downloadSnapshot(fakeClient({ query: () => copy }), 'evt1');
    const inCopy = async (at = 2_000) =>
      reservationsInCopy((await loadOfflineState('evt1')).snapshot, at);
    expect((await inCopy()).map(({ number, productIds }) => [number, productIds])).toEqual([
      [3, ['c']],
      [7, ['a', 'b']],
    ]);
    expect(await inCopy(5_000)).toEqual([]);

    const pickup = sale('s1', 'a');
    pickup.items[0].reservationId = 'r1' as never;
    await enqueueSale('evt1', pickup);
    expect((await inCopy()).map(({ number }) => number)).toEqual([3]);
    const found = lookupOffline((await loadOfflineState('evt1')).snapshot, 'b');
    expect(found).toMatchObject({ status: 'available', reservation: undefined });
  });

  it('lowers the fee cap of the sellers of a queued direct sale, until it is booked', async () => {
    const capped = (id: string, seller: string, feeCapLeft: number) =>
      ({ ...item(id), sellerId: seller, feeCapLeft }) as CheckoutSnapshot['items'][number];
    const copy = (): CheckoutSnapshot => ({
      takenAt: 1_000,
      items: [capped('a', 'u1', 20), capped('b', 'u1', 20), capped('c', 'u2', 20)],
    });
    const client = fakeClient({ query: copy, mutation: bookAll() });
    await downloadSnapshot(client, 'evt');
    await enqueueSale('evt', { ...sale('s1', 'a'), directSale: true }, { u1: 14 });

    let state = await loadOfflineState('evt');
    expect(lookupOffline(state.snapshot, 'b')?.feeCapLeft).toBe(6);
    expect(lookupOffline(state.snapshot, 'c')?.feeCapLeft).toBe(20);
    // The next cart takes the rest: nothing is left
    await enqueueSale('evt', { ...sale('s2', 'b'), directSale: true }, { u1: 6 });
    state = await loadOfflineState('evt');
    expect(lookupOffline(state.snapshot, 'b')?.feeCapLeft).toBe(0);

    // A fresh copy while the sales still wait: they still count
    await downloadSnapshot(fakeClient({ query: copy }), 'evt');
    state = await loadOfflineState('evt');
    expect(lookupOffline(state.snapshot, 'b')?.feeCapLeft).toBe(0);

    // Booked: the backend's copy has them, nothing is subtracted twice
    await flushQueue(client, 'evt');
    state = await loadOfflineState('evt');
    expect(state.feeCapSpent).toEqual({});
    await downloadSnapshot(client, 'evt');
    state = await loadOfflineState('evt');
    expect(lookupOffline(state.snapshot, 'b')?.feeCapLeft).toBe(20);
  });

  it('books the queue in batches of 50 and counts the conflicts', async () => {
    for (let i = 0; i < 60; i++) await enqueueSale('evt', sale(`s${i}`, `p${i}`));
    const client = fakeClient({ mutation: bookAll({ s3: ['p3'] }) });

    const result = await flushQueue(client, 'evt');

    expect(result).toEqual({ booked: 60, conflicts: 1 });
    expect(client.mutation).toHaveBeenCalledTimes(2);
    expect((client.mutation.mock.calls[0][1] as { sales: unknown[] }).sales).toHaveLength(50);
    expect((await loadOfflineState('evt')).queue).toEqual([]);
  });

  it('keeps the queue when the connection is gone and runs one sync at a time', async () => {
    await enqueueSale('evt', sale('s1', 'a'));
    const offline = fakeClient({
      mutation: () => {
        throw new TypeError('Failed to fetch');
      },
    });
    await expect(flushQueue(offline, 'evt')).rejects.toThrow('Failed to fetch');
    expect((await loadOfflineState('evt')).queue).toHaveLength(1);

    const online = fakeClient({ mutation: bookAll() });
    const [first, second] = await Promise.all([
      flushQueue(online, 'evt'),
      flushQueue(online, 'evt'),
    ]);
    // One request; the booked sale counts once
    expect([first, second]).toEqual([
      { booked: 1, conflicts: 0 },
      { booked: 0, conflicts: 0 },
    ]);
    expect(online.mutation).toHaveBeenCalledTimes(1);
  });

  it('keeps only the synced proof titles and sale ID across a restart', async () => {
    const soldAt = Date.now();
    const proofs = [{ productId: 'a' }, { productId: 'b' }];
    await enqueueSale('evt', { ...sale('first', 'a', 'b', 'c'), soldAt, proofs });
    await enqueueSale('evt', {
      ...sale('second', 'a'),
      soldAt,
      proofs,
      buyerEmail: 'buyer@example.org',
    });
    await flushQueue(fakeClient({ mutation: bookAll({ first: ['b'] }) }), 'evt');
    resetOfflineCheckout();
    expect((await loadOfflineState('evt')).proofHistory).toEqual([
      { deskSaleId: 'first', soldAt, titles: ['Artikel a'] },
    ]);
  });

  it('does not count a sale an earlier sync already booked', async () => {
    await enqueueSale('evt', sale('s1', 'a'));
    const client = fakeClient({
      mutation: () => [{ deskSaleId: 's1', bookedNow: false, purchaseIds: ['p'], conflicts: [] }],
    });
    expect(await flushQueue(client, 'evt')).toEqual({ booked: 0, conflicts: 0 });
    expect((await loadOfflineState('evt')).queue).toEqual([]);
  });

  it('keeps the sales when the backend refuses the whole sync', async () => {
    await enqueueSale('evt', sale('s1', 'a'));
    const refusing = fakeClient({
      mutation: () => {
        throw new ApiError(403, { code: 'forbidden', message: 'Kein Zugriff auf dieses Event' });
      },
    });
    await expect(flushQueue(refusing, 'evt')).rejects.toThrow(ApiError);
    await expect(flushQueue(refusing, 'evt')).rejects.toThrow(ApiError);
    expect((await loadOfflineState('evt')).queue).toHaveLength(1);

    // Back in the team: booked once
    const online = fakeClient({ mutation: bookAll() });
    expect(await flushQueue(online, 'evt')).toEqual({ booked: 1, conflicts: 0 });
    expect((await loadOfflineState('evt')).queue).toEqual([]);
  });

  it('another user on the device neither sees nor books the sales', async () => {
    setDeviceOwner('cashier-a');
    await enqueueSale('evt', sale('s1', 'a'));
    setDeviceOwner('cashier-b');
    const client = fakeClient({ mutation: bookAll() });
    expect((await loadOfflineState('evt')).queue).toEqual([]);
    expect(await flushQueue(client, 'evt')).toEqual({ booked: 0, conflicts: 0 });
    expect(client.mutation).not.toHaveBeenCalled();

    setDeviceOwner('cashier-a');
    expect((await loadOfflineState('evt')).queue).toHaveLength(1);
    setDeviceOwner(null);
  });

  it('does not send a new cashier’s sales through an earlier sync', async () => {
    setDeviceOwner('cashier-a');
    await enqueueSale('evt', sale('a', 'a'));
    const client = fakeClient({ mutation: bookAll() });
    const sending = flushQueue(client, 'evt');
    setDeviceOwner('cashier-b');
    await enqueueSale('evt', sale('b', 'b'));
    await sending;
    expect(client.mutation).not.toHaveBeenCalled();
    expect((await loadOfflineState('evt')).queue.map((s) => s.deskSaleId)).toEqual(['b']);
    setDeviceOwner(null);
  });

  it('a sale stays with its cashier when another one signs in while it is written', async () => {
    setDeviceOwner('cashier-a');
    await loadOfflineState('evt');
    const queued = enqueueSale('evt', sale('s1', 'a'));
    setDeviceOwner('cashier-b');
    await queued;

    expect((await loadOfflineState('evt')).queue).toEqual([]);
    setDeviceOwner('cashier-a');
    expect((await loadOfflineState('evt')).queue).toHaveLength(1);
    setDeviceOwner(null);
  });
});
