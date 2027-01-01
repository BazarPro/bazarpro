import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useQuery } from '../../../lib/api/react';
import { type FunctionReference } from '../../../lib/api/types';
import { getFunctionName } from '../../../lib/api/functions';
import { SearchEventsPage } from './SearchEventsPage';

vi.mock('../../../lib/api/react', () => ({
  useQuery: vi.fn(),
  useOptionalQuery: (query: never, args: never) => useQuery(query, args),
  useMutation: () => vi.fn(),
  useAuthState: () => ({}),
}));
vi.mock('../../../components/ui/image-with-fallback', () => ({ ImageWithFallback: () => null }));
// The dialogs have their own logic; here it only matters that the page opens them
vi.mock('../../../components/events/EventRegistrationDialog', () => ({
  EventRegistrationDialog: ({
    open,
    eventTitle,
    onSuccess,
  }: {
    open: boolean;
    eventTitle: string;
    onSuccess: () => void;
  }) =>
    open ? (
      <div role="dialog" aria-label={`Anmeldung ${eventTitle}`}>
        <button onClick={onSuccess}>fertig</button>
      </div>
    ) : null,
}));
vi.mock('../../../components/events/PostRegistrationSuccessDialog', () => ({
  PostRegistrationSuccessDialog: ({ open, eventTitle }: { open: boolean; eventTitle: string }) =>
    open ? <div role="dialog" aria-label={`Angemeldet ${eventTitle}`} /> : null,
}));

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
const PAST = event('e3', 'Frühjahrsbasar', -30);

function mockQueries(
  registered: unknown[] | undefined,
  unread: Record<string, unknown> = {},
  excluded: unknown[] = [],
  notices: Record<string, number> = {},
  applications: unknown[] = []
) {
  vi.mocked(useQuery).mockImplementation(((query: unknown, args: unknown) => {
    if (!query || args === 'skip') return undefined;
    switch (getFunctionName(query as FunctionReference<'query'>)) {
      case 'events.get':
        return (args as { includePast: boolean }).includePast ? [MINE, OTHER, PAST] : [MINE, OTHER];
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
    <MemoryRouter initialEntries={['/browse-events']}>
      <Routes>
        <Route path="/browse-events" element={<SearchEventsPage />} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>
  );
}

function search(text: string) {
  const field = screen.getByLabelText('PLZ, Ort oder Name des Basars');
  fireEvent.change(field, { target: { value: text } });
  fireEvent.submit(field.closest('form')!);
}

describe('find bazaars', () => {
  beforeEach(() => {
    vi.mocked(useQuery).mockReset();
  });

  it('shows the search like the public page, with one heading', () => {
    mockQueries([]);
    renderPage();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Welcher Basar ist in deiner Nähe?' })
    ).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Meine Basare' })).toBeNull();
    expect(screen.getByText('Herbstbasar')).toBeTruthy();
  });

  it('keeps the own bazaars in the results, marked and leading to the overview', () => {
    mockQueries([MINE]);
    renderPage();
    const card = screen.getByText('Herbstbasar').closest('article')!;
    expect(within(card).getByText('Angemeldet')).toBeTruthy();
    expect(within(card).queryByRole('button', { name: 'Als Verkäufer anmelden' })).toBeNull();
    fireEvent.click(within(card).getByRole('link', { name: 'In meiner Übersicht' }));
    expect(screen.getByTestId('location').textContent).toBe('/');
  });

  it('marks a bazaar the seller was excluded from, without joining', () => {
    const excludedAt = new Date(2026, 10, 14).getTime();
    mockQueries([], {}, [{ event: OTHER, exclusion: { excludedAt, reason: 'x' } }]);
    renderPage();
    const card = screen.getByText(LONG_TITLE).closest('article')!;
    expect(within(card).getByText('Ausgeschlossen')).toBeTruthy();
    expect(within(card).queryByRole('button', { name: 'Als Verkäufer anmelden' })).toBeNull();
  });

  it('shows the whole title of long names over two lines', () => {
    mockQueries([]);
    renderPage();
    const title = screen.getByRole('heading', { name: LONG_TITLE });
    expect(title.getAttribute('title')).toBe(LONG_TITLE);
    expect(title.className).toContain('line-clamp-2');
  });

  it('does not offer to join while the registrations load', () => {
    mockQueries(undefined);
    renderPage();
    expect(screen.queryByRole('button', { name: 'Als Verkäufer anmelden' })).toBeNull();
  });

  it('searches around a place', async () => {
    mockQueries([MINE]);
    renderPage();
    search('89075');
    expect(await screen.findByText(/unter 5 km|ca\. \d+ km/)).toBeTruthy();
    expect(screen.getByText(LONG_TITLE)).toBeTruthy();
    search('Hamburg');
    expect(
      await screen.findByText(/Im Umkreis von 25 km gibt es gerade keinen Basar/)
    ).toBeTruthy();
  });

  it('says which bazaars a search around a place cannot tell about, and finds names', async () => {
    mockQueries([]);
    renderPage();
    search('89075');
    // MINE has no postal code
    expect(await screen.findByText(/^1 Basar fehlt hier/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Alle Basare zeigen' }));
    expect(screen.queryByText(/fehlt hier/)).toBeNull();
    expect(screen.getByText(MINE.title)).toBeTruthy();

    search(MINE.title);
    expect(await screen.findByRole('heading', { name: /^1 Basar mit „/ })).toBeTruthy();
    expect(screen.queryByText(LONG_TITLE)).toBeNull();
    expect(screen.queryByText(/finden wir weder/)).toBeNull();

    // Only over ones have the name
    search('Frühjahrsbasar');
    expect(await screen.findByText(/Zu „Frühjahrsbasar“ gibt es hier/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vergangene zeigen' }));
    expect(screen.getByText('Frühjahrsbasar')).toBeTruthy();
  });

  it('loads past bazaars on request and marks them as over', () => {
    mockQueries([]);
    renderPage();
    expect(screen.queryByText('Frühjahrsbasar')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Vergangene' }));
    const card = screen.getByText('Frühjahrsbasar').closest('article')!;
    expect(within(card).getByText('Vorbei')).toBeTruthy();
    // Readable: the card itself is not faded
    expect(card.className).not.toContain('opacity');
  });

  it('opens the registration and then the confirmation', async () => {
    mockQueries([MINE]);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Als Verkäufer anmelden' }));
    // Its code loads with the click
    const dialog = await screen.findByRole('dialog', { name: `Anmeldung ${LONG_TITLE}` });
    fireEvent.click(within(dialog).getByRole('button', { name: 'fertig' }));
    expect(screen.getByRole('dialog', { name: `Angemeldet ${LONG_TITLE}` })).toBeTruthy();
  });

  it('opens the details of a bazaar', () => {
    mockQueries([MINE]);
    renderPage();
    fireEvent.click(screen.getByRole('link', { name: LONG_TITLE }));
    expect(screen.getByTestId('location').textContent).toBe('/public-events/e2');
  });

  it('offers to apply where the team chooses, also when all places are taken', () => {
    const chosen = { features: { applications: true }, vendorLimit: 2, sellerCount: 2 };
    mockQueries([], {}, [], {}, []);
    const answer = vi.mocked(useQuery).getMockImplementation()!;
    vi.mocked(useQuery).mockImplementation(((query: never, args: never) =>
      query && getFunctionName(query) === 'events.get'
        ? [{ ...OTHER, ...chosen }]
        : answer(query, args)) as typeof useQuery);
    renderPage();
    expect(screen.getByRole('button', { name: 'Bewerben' })).toBeEnabled();
  });

  it('marks a bazaar the seller applied at, without applying again', () => {
    mockQueries([], {}, [], {}, [{ event: OTHER, status: 'waiting', appliedAt: 1 }]);
    renderPage();
    const card = screen.getByRole('link', { name: LONG_TITLE }).closest('article')!;
    expect(within(card).getByText('Warteliste')).toBeVisible();
    expect(within(card).queryByRole('button', { name: 'Als Verkäufer anmelden' })).toBeNull();
  });
});
