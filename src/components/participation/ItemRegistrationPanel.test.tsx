import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Doc, Id } from '../../lib/api/types';
import { ItemRegistrationPanel } from './ItemRegistrationPanel';

const setItemRegistrationOpen = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api/react', () => ({ useMutation: () => setItemRegistrationOpen }));

const HOUR = 3_600_000;
const eventId = '0199f2a4-7c1e-7b3a-9d2e-5f6a7b8c9d0e' as Id<'events'>;

function renderPanel(
  event: Partial<Doc<'events'>> & { itemPlacesLeft?: number } = {},
  canSwitch = true
) {
  const now = Date.now();
  render(
    <MemoryRouter>
      <ItemRegistrationPanel
        canSwitch={canSwitch}
        event={{ _id: eventId, startDate: now + HOUR, endDate: now + 9 * HOUR, ...event }}
      />
    </MemoryRouter>
  );
}

describe('registration of items on the items page', () => {
  beforeEach(() => setItemRegistrationOpen.mockReset().mockResolvedValue(null));

  it('is open until the bazaar starts and can be closed', async () => {
    renderPanel();
    expect(screen.getByText('Artikel-Anmeldung offen')).toBeVisible();
    expect(screen.getByText(/^bis /)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Artikel-Anmeldung schließen' }));
    await waitFor(() =>
      expect(setItemRegistrationOpen).toHaveBeenCalledWith({ eventId, open: false })
    );
  });

  it('is closed after the drop-off and can be opened again', async () => {
    renderPanel({ sellerLogistics: { dropoffEnd: Date.now() - HOUR } });
    expect(screen.getByText('Artikel-Anmeldung geschlossen')).toBeVisible();
    expect(screen.getByText(/^seit /)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Artikel-Anmeldung öffnen' }));
    await waitFor(() =>
      expect(setItemRegistrationOpen).toHaveBeenCalledWith({ eventId, open: true })
    );
  });

  it('shows helpers the state without the switch', () => {
    renderPanel({ features: { itemRegistrationOpen: false } }, false);
    expect(screen.getByText('Artikel-Anmeldung geschlossen')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('shows the places for items of the whole market, only with a limit', () => {
    renderPanel({ features: { maxItemsTotal: 400 }, itemPlacesLeft: 100 });
    const items = within(screen.getByTestId('item-places'));
    expect(items.getByText('300')).toBeVisible();
    expect(items.getByText('/ 400')).toBeVisible();
    expect(items.getByText('Noch 100 Artikel möglich')).toBeVisible();
    cleanup();
    renderPanel({ features: { maxItemsTotal: 400 }, itemPlacesLeft: 0 });
    expect(screen.getByText('Alle Plätze für Artikel belegt')).toBeVisible();
    cleanup();
    renderPanel();
    expect(screen.queryByTestId('item-places')).toBeNull();
  });

  it('is gone once the bazaar is over', () => {
    renderPanel({ startDate: Date.now() - 9 * HOUR, endDate: Date.now() - HOUR });
    expect(screen.queryByTestId('item-registration-panel')).toBeNull();
  });
});
