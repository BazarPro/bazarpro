import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Doc, Id } from '../../lib/api/types';
import { ItemRegistrationPanel } from './ItemRegistrationPanel';

const setItemRegistrationOpen = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api/react', () => ({ useMutation: () => setItemRegistrationOpen }));

const HOUR = 3_600_000;
const eventId = '0199f2a4-7c1e-7b3a-9d2e-5f6a7b8c9d0e' as Id<'events'>;

function renderPanel(event: Partial<Doc<'events'>> = {}, canSwitch = true) {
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

  it('is gone once the bazaar is over', () => {
    renderPanel({ startDate: Date.now() - 9 * HOUR, endDate: Date.now() - HOUR });
    expect(screen.queryByTestId('item-registration-panel')).toBeNull();
  });
});
