import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useQuery } from '../../lib/api/react';
import { type FunctionReference } from '../../lib/api/types';
import { getFunctionName } from '../../lib/api/functions';
import { MyBazaars } from './MyBazaars';

const leaveEvent = vi.hoisted(() => vi.fn());

vi.mock('../../lib/api/react', () => {
  const useQuery = vi.fn();
  return {
    useQuery,
    useOptionalQuery: useQuery,
    useMutation: () => leaveEvent,
    useAuthState: () => ({}),
  };
});
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../../components/ui/image-with-fallback', () => ({ ImageWithFallback: () => null }));
const DAY = 24 * 60 * 60 * 1000;
const LONG_TITLE = 'Großer Kinderkleider- und Spielzeugbasar der Grundschule am Lindenplatz';

function event(id: string, title: string, inDays: number) {
  const startDate = Date.now() + inDays * DAY;
  return {
    _id: id,
    title,
    description: '',
    location: 'Ulm',
    startDate,
    endDate: startDate + DAY,
    categories: [],
    services: [],
    commission: 10,
  };
}

const MINE = {
  ...event('e1', 'Herbstbasar', 3),
  sellerLogistics: { dropoffStart: Date.now() + 2 * DAY },
};
const OTHER = { ...event('e2', LONG_TITLE, 10), postalCode: '89073', city: 'Ulm' };

function mockQueries(
  registered: unknown[] | undefined,
  unread: Record<string, unknown> = {},
  excluded: unknown[] = [],
  notices: Record<string, number> = {},
  teamNote: { text: string } | null = null,
  applications: unknown[] = []
) {
  vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) => {
    if (!query || args === 'skip') return undefined;
    switch (getFunctionName(query as FunctionReference<'query'>)) {
      case 'events.getMyRegisteredEvents':
        return registered;
      case 'events.getMyProductCountForEvent':
        return 4;
      case 'sellerNumbers.getMySellerNumber':
        return 12;
      case 'broadcasts.getMyUnreadMessages':
        return unread;
      case 'eventExclusions.getMyExcludedEvents':
        return excluded;
      case 'eventApplications.getMyApplications':
        return applications;
      case 'notifications.getUnreadNoticeCounts':
        return notices;
      case 'sellerNotes.getMine':
        return teamNote;
      default:
        return undefined;
    }
  }) as typeof useQuery);
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<MyBazaars />} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('my bazaars on the overview', () => {
  beforeEach(() => {
    vi.mocked(useQuery).mockReset();
    leaveEvent.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
  });

  it('lists the own bazaars with a way to find more', () => {
    mockQueries([MINE]);
    renderPage();
    const mine = screen.getByRole('region', { name: 'Meine Basare' });
    expect(within(mine).getByText('Herbstbasar')).toBeTruthy();
    expect(within(mine).queryByText(LONG_TITLE)).toBeNull();
    fireEvent.click(within(mine).getByRole('link', { name: 'Neuen Basar finden' }));
    expect(screen.getByTestId('location').textContent).toBe('/browse-events');
  });

  it('shows nothing without a bazaar: the roadmap leads to the search', () => {
    mockQueries([]);
    renderPage();
    expect(screen.queryByRole('region', { name: 'Meine Basare' })).toBeNull();
  });

  it('shows seller number, items and hand-in time', () => {
    mockQueries([MINE]);
    renderPage();
    const mine = screen.getByRole('region', { name: 'Meine Basare' });
    expect(within(mine).getByText(/Nr\. 12/)).toBeTruthy();
    expect(within(mine).getByRole('link', { name: 'Meine Artikel (4)' })).toBeTruthy();
    expect(within(mine).getByText('Abgabe:')).toBeTruthy();
  });

  it('says how many items were taken in, without the rejected ones (#472)', () => {
    mockQueries([MINE]);
    const other = vi.mocked(useQuery).getMockImplementation()!;
    vi.mocked(useQuery).mockImplementation(((query: FunctionReference<'query'>, args: unknown) =>
      getFunctionName(query) === 'eventProducts.getMyEventProductStatuses'
        ? ['announced', 'available', 'reserved', 'sold', 'rejected'].map((status, i) => ({
            productId: `p${i}`,
            status,
          }))
        : other(query as never, args as never)) as typeof useQuery);
    renderPage();
    expect(screen.getByText('3 von 4 Artikeln angenommen')).toBeVisible();
  });

  it('shows what the team wrote for the seller, with the way to the page', () => {
    mockQueries([MINE], {}, [], {}, { text: 'Bitte die blaue Box mitnehmen' });
    renderPage();
    fireEvent.click(
      screen.getByRole('link', { name: 'Hinweis vom Team: Bitte die blaue Box mitnehmen' })
    );
    expect(screen.getByTestId('location').textContent).toBe('/public-events/e1');
  });

  it('asks what happens to unsold items in the last days before the bazaar (#491)', () => {
    mockQueries([MINE, OTHER]);
    renderPage();
    const links = screen.getAllByRole('link', { name: 'Was passiert mit Unverkauftem?' });
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/my-products/leftovers?event=e1',
    ]);
  });

  it('leaves out a hand-in that is already over', () => {
    const past = Date.now() - 2 * DAY;
    mockQueries([
      { ...MINE, sellerLogistics: { dropoffStart: past, dropoffEnd: past + 3600_000 } },
    ]);
    renderPage();
    expect(screen.queryByText('Abgabe:')).toBeNull();
  });

  it('shows an exclusion and clears its marker', () => {
    const excludedAt = new Date(2026, 10, 14).getTime();
    leaveEvent.mockResolvedValue(null);
    mockQueries([], {}, [{ event: OTHER, exclusion: { excludedAt, reason: 'Nichts abgeholt' } }], {
      participation: 1,
    });
    renderPage();
    const mine = screen.getByRole('region', { name: 'Meine Basare' });
    expect(within(mine).getByText(LONG_TITLE)).toBeTruthy();
    expect(within(mine).getByText('Ausgeschlossen')).toBeTruthy();
    expect(within(mine).getByText('Ausgeschlossen seit 14. November 2026')).toBeTruthy();
    // The reason stays on the bazaar page, the card keeps its height
    expect(within(mine).queryByText('Begründung: Nichts abgeholt')).toBeNull();
    // Neither joining nor leaving
    expect(within(mine).queryByRole('button', { name: 'Vom Basar abmelden' })).toBeNull();
    // Seen here: the red marker at "Übersicht" goes
    expect(leaveEvent).toHaveBeenCalledWith({ area: 'participation' });
  });

  it('leaves a bazaar after confirming', async () => {
    leaveEvent.mockResolvedValue(null);
    mockQueries([MINE]);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Vom Basar abmelden' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Abmelden' }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Abmeldung von Herbstbasar erfolgreich')
    );
    expect(leaveEvent).toHaveBeenCalledWith({ eventId: 'e1' });
  });

  it('reports when leaving fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    leaveEvent.mockRejectedValue(new Error(''));
    mockQueries([MINE]);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Vom Basar abmelden' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Abmelden' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Abmeldung fehlgeschlagen', {
        description: 'Ein unbekannter Fehler ist aufgetreten.',
      })
    );
  });

  it('leads to the bazaar page for new messages', () => {
    mockQueries([MINE], { e1: { count: 2 } });
    renderPage();
    fireEvent.click(screen.getByRole('link', { name: /2 neue Nachrichten vom Veranstalter/ }));
    expect(screen.getByTestId('location').textContent).toBe('/public-events/e1');
  });

  it('leads to the items of an own bazaar', () => {
    mockQueries([MINE]);
    renderPage();
    fireEvent.click(screen.getByRole('link', { name: 'Meine Artikel (4)' }));
    expect(screen.getByTestId('location').textContent).toBe('/my-products');
  });

  it('shows applications apart, also before the first bazaar', () => {
    mockQueries([], {}, [], {}, null, [{ event: OTHER, status: 'open', appliedAt: 1 }]);
    renderPage();
    expect(screen.getByRole('heading', { name: 'Meine Bewerbungen' })).toBeVisible();
    expect(screen.getByText(/^Noch hast du keinen Platz/)).toBeVisible();
    expect(screen.queryByText('Angemeldet')).toBeNull();
    expect(screen.getByRole('button', { name: 'Bewerbung zurückziehen' })).toBeEnabled();
  });

  it('shows what the team wrote when it declined (#486)', () => {
    const answer = 'Diesmal waren es zu viele.';
    mockQueries([], {}, [], {}, null, [{ event: OTHER, status: 'declined', appliedAt: 1, answer }]);
    renderPage();
    expect(screen.getByText(`Nachricht vom Team: ${answer}`)).toBeVisible();
  });
});
