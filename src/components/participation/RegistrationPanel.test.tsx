import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Doc, Id } from '../../lib/api/types';
import { RegistrationPanel } from './RegistrationPanel';

const setRegistrationOpen = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api/react', () => ({ useMutation: () => setRegistrationOpen }));

const HOUR = 3_600_000;
const eventId = '0199f2a4-7c1e-7b3a-9d2e-5f6a7b8c9d0e' as Id<'events'>;

function renderPanel(event: Partial<Doc<'events'>> = {}, canSwitch = true, sellers?: number) {
  render(
    <MemoryRouter>
      <RegistrationPanel
        canSwitch={canSwitch}
        sellers={sellers}
        event={{
          _id: eventId,
          visibility: 'public',
          startDate: Date.now() + 16 * HOUR,
          endDate: Date.now() + 24 * HOUR,
          ...event,
        }}
      />
    </MemoryRouter>
  );
}

describe('registration on the sellers page', () => {
  beforeEach(() => setRegistrationOpen.mockReset().mockResolvedValue(null));

  it('shows the places taken out of the limit', () => {
    renderPanel({ vendorLimit: 50, sellerCount: 30 });
    expect(screen.getByText('30')).toBeVisible();
    expect(screen.getByText('/ 50')).toBeVisible();
    expect(screen.getByText('Noch 20 Plätze frei')).toBeVisible();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '30');
  });

  it('counts the sellers when there is no limit', () => {
    renderPanel({ sellerCount: 1 });
    expect(screen.getByText('1 Verkäufer')).toBeVisible();
    expect(screen.getByText(/Kein Limit/)).toBeVisible();
  });

  it('without a limit the backend counts no places: the sellers of the list are shown', () => {
    renderPanel({}, true, 4);
    expect(screen.getByText('4 Verkäufer')).toBeVisible();
  });

  it('says when all places are taken', () => {
    renderPanel({ vendorLimit: 50, sellerCount: 50 });
    expect(
      within(screen.getByTestId('registration-details')).getByText('Voll belegt')
    ).toBeVisible();
    expect(screen.getByText('Alle Plätze belegt')).toBeVisible();
  });

  it('leaves the limit for items to the items page', () => {
    renderPanel({ vendorLimit: 50, sellerCount: 30, features: { maxItemsTotal: 400 } });
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
    expect(screen.queryByText(/400/)).toBeNull();
  });

  it('is closed with the registration of items, and opens both', async () => {
    renderPanel({ features: { itemRegistrationOpen: false } });
    expect(screen.getByText(/Artikel-Anmeldung beendet/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Anmeldung öffnen' }));
    await waitFor(() => expect(setRegistrationOpen).toHaveBeenCalledWith({ eventId, open: true }));
  });

  it('announces both changes when both switches were off', async () => {
    const success = vi.spyOn(toast, 'success');
    renderPanel({ features: { registrationOpen: false, itemRegistrationOpen: false } });
    fireEvent.click(screen.getByRole('button', { name: 'Anmeldung öffnen' }));
    await waitFor(() =>
      expect(success).toHaveBeenCalledWith('Anmeldung ist offen, auch für Artikel')
    );
    success.mockRestore();
  });

  it('shows the access code sellers need', () => {
    renderPanel({ accessCode: 'SKI2026', visibility: 'approved' });
    expect(screen.getByText('SKI2026')).toBeVisible();
    expect(screen.getByTitle('Verkäufer brauchen diesen Code zum Anmelden')).toBeVisible();
    expect(screen.getByText(/Nur mit Link und Zugangscode/)).toBeVisible();
  });

  it('lets the organizer close and open the registration', async () => {
    renderPanel({ features: { registrationEndsAt: Date.now() + HOUR } });
    expect(
      within(screen.getByTestId('registration-details')).getByText('Anmeldung offen')
    ).toBeVisible();
    expect(screen.getByText(/^bis /)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Anmeldung schließen' }));
    await waitFor(() => expect(setRegistrationOpen).toHaveBeenCalledWith({ eventId, open: false }));
  });

  it('offers to open a closed registration, not to helpers', () => {
    renderPanel({ features: { registrationOpen: false } });
    expect(
      within(screen.getByTestId('registration-details')).getByText('Anmeldung geschlossen')
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Anmeldung öffnen' })).toBeVisible();

    renderPanel({ features: { registrationOpen: false } }, false);
    expect(screen.getAllByRole('button', { name: 'Anmeldung öffnen' })).toHaveLength(1);
  });

  it('is gone once the bazaar is over', () => {
    renderPanel({ endDate: Date.now() - HOUR });
    expect(screen.queryByTestId('registration-panel')).toBeNull();
  });
});
