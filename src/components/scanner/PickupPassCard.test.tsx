import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Id } from '../../lib/api/types';
import { PickupPassCard } from './PickupPassCard';

const state = vi.hoisted(() => ({
  pass: undefined as unknown,
  failed: false,
  disconnected: false,
  handOver: vi.fn(),
}));
vi.mock('../../lib/api/react', () => ({
  useQueryResult: () => ({ value: state.pass, loading: false, failed: state.failed }),
  useMutation: () => state.handOver,
}));
vi.mock('../../lib/offlineMode', () => ({ useDisconnected: () => state.disconnected }));
vi.mock('../ui/StorageImage', () => ({ StorageImage: () => null }));

const DAY = 24 * 3600 * 1000;
const valid = {
  state: 'valid',
  eventTitle: 'Herbstbasar',
  sellerId: 'v1',
  sellerNumber: 17,
  sellerName: 'Erika Muster',
  validUntil: Date.now() + DAY,
  items: [
    { productId: 'p1', title: 'Mantel', locationLabel: 'Tisch 4' },
    { productId: 'p2', title: 'Rad' },
  ],
  donationCount: 1,
  missingTitles: [],
  paidOut: false,
};
const card = (canReturn = true, eventEnd = Date.now() - DAY) => (
  <PickupPassCard
    eventId={'e1' as Id<'events'>}
    token="abc"
    eventEnd={eventEnd}
    canReturn={canReturn}
    onOpenSeller={vi.fn()}
  />
);
const button = () => screen.queryByRole('button', { name: 'Übergabe bestätigen' });

beforeEach(() => {
  state.pass = valid;
  state.failed = false;
  state.disconnected = false;
  state.handOver.mockReset().mockResolvedValue({ returnedCount: 2 });
});

describe('PickupPassCard (#420)', () => {
  it('shows bazaar, number and items, and hands over what it showed', async () => {
    render(card());
    expect(screen.getByText('Abholschein für Nr. 17')).toBeVisible();
    expect(screen.getByText('Herbstbasar')).toBeVisible();
    expect(screen.getByText('Platz: Tisch 4')).toBeVisible();
    expect(screen.getByText('Ein weiterer Artikel bleibt als Spende hier.')).toBeVisible();
    expect(state.handOver).not.toHaveBeenCalled();
    fireEvent.click(button()!);
    await waitFor(() => expect(screen.getByText('2 Artikel übergeben')).toBeVisible());
    expect(state.handOver).toHaveBeenCalledWith({
      eventId: 'e1',
      token: 'abc',
      productIds: ['p1', 'p2'],
    });
  });

  it('names the seller and what nobody found, which is not handed over (#495)', () => {
    state.pass = { ...valid, missingTitles: ['Roller'] };
    render(card());
    expect(screen.getByText('Erika Muster')).toBeVisible();
    expect(screen.getByText('Nicht auffindbar: Roller')).toBeVisible();
  });

  it('does not call a pass unknown when it could not be checked', () => {
    state.pass = undefined;
    state.failed = true;
    render(card());
    expect(screen.queryByText('Dieser Abholschein gilt nicht für diesen Basar.')).toBeNull();
    expect(screen.getByText(/ließ sich gerade nicht prüfen/)).toBeVisible();
  });

  it('cannot confirm without a connection, even with an answer from before', () => {
    state.disconnected = true;
    render(card());
    expect(screen.getByText(/Ohne Internet/)).toBeVisible();
    expect(button()).toBeNull();
  });

  it.each(['used', 'revoked', 'expired'])('refuses a pass that is %s', (what) => {
    state.pass = { ...valid, state: what, usedAt: Date.now(), items: [] };
    render(card());
    expect(screen.getByRole('alert')).toBeVisible();
    expect(button()).toBeNull();
  });

  it('refuses a pass of another bazaar, and needs the right to give items back', () => {
    const { rerender } = render(card(false));
    expect(button()).toBeNull();
    state.pass = null;
    rerender(card());
    expect(screen.getByText('Dieser Abholschein gilt nicht für diesen Basar.')).toBeVisible();
  });

  it('warns while the bazaar runs', () => {
    render(card(true, Date.now() + DAY));
    expect(screen.getByText(/Der Basar läuft noch/)).toBeVisible();
    expect(button()).toBeEnabled();
  });

  it('hands nothing over once the seller is paid out', () => {
    state.pass = { ...valid, paidOut: true };
    render(card());
    expect(screen.getByText('Schon abgerechnet')).toBeVisible();
    expect(screen.queryByText('Mantel')).toBeNull();
    expect(button()).toBeNull();
  });
});
