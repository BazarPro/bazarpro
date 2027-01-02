import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthState, useQuery } from '../../lib/api/react';
import { getFunctionName } from '../../lib/api/functions';
import type { FunctionReference } from '../../lib/api/types';
import { useInstanceConfig } from '../../hooks/useInstanceConfig';
import { AllBazaarsPage, DashboardPage } from './DashboardPage';
import { HomePage } from './HomePage';
import { resetSelectedEvent, selectEvent } from '../../lib/selectedEvent';

const markSeen = vi.hoisted(() => vi.fn(async () => null));
vi.mock('../../lib/api/react', () => ({
  useQuery: vi.fn(),
  useOptionalQuery: (...args: unknown[]) => (useQuery as (...all: unknown[]) => unknown)(...args),
  useQueryResult: (ref: Parameters<typeof useQuery>[0]) => ({
    value: useQuery(ref, {}),
    loading: false,
  }),
  useAuthState: vi.fn(),
  useMutation: () => markSeen,
}));
vi.mock('../../hooks/useInstanceConfig', () => ({ useInstanceConfig: vi.fn() }));
const role = vi.hoisted(() => ({ current: 'participant' }));
vi.mock('../../context/UserRoleContext', () => ({
  useUserRole: () => ({ role: role.current }),
}));
// Tested on its own (MyBazaars.test.tsx); here only that it is on the overview
vi.mock('../../components/participation/MyBazaars', () => ({
  MyBazaars: () => <section aria-label="Meine Basare" />,
}));
vi.mock('../../components/products/LabelPrintDialog', () => ({
  LabelPrintDialog: ({ products }: { products: unknown[] }) => (
    <div role="dialog">{products.length} Etiketten</div>
  ),
}));
vi.mock('../administrator/AdminOverviewPage', () => ({
  AdminOverviewPage: () => <h1>Admin-Übersicht</h1>,
}));

const DAY = 24 * 3600 * 1000;
const now = Date.now();
const kita = {
  _id: 'e1',
  title: 'Kinderbasar Kita Sonnenschein – Herbst-Flohmarkt für Kinderkleidung und Spielzeug',
  startDate: now + 3 * DAY,
  endDate: now + 3 * DAY + 6 * 3600 * 1000,
  location: 'Turnhalle Ulm',
};

let results: Record<string, unknown>;

function seller(overrides: Record<string, unknown> = {}) {
  results = {
    'users.viewer': { _id: 'u1', firstName: 'Erika' },
    'events.getMyRegisteredEvents': [
      kita,
      { _id: 'e2', title: 'Fahrradbörse', startDate: now + 30 * DAY, endDate: now + 31 * DAY },
      { _id: 'old', title: 'Frühjahrsbasar', startDate: now - 90 * DAY, endDate: now - 89 * DAY },
    ],
    'products.getMyProducts': [
      { _id: 'p1', eventIds: ['e1'] },
      { _id: 'p2', eventIds: ['e1'] },
      { _id: 'p3', eventIds: ['e1'], sold: true },
      { _id: 'p4', eventIds: [] },
    ],
    'purchases.getMySales': [
      { event: kita, paid: true, sellerNumber: 17, items: [{}, {}], totals: { payout: 12.5 } },
    ],
    'notifications.getUnreadNoticeCounts': { products: 0, sales: 2, messages: 0, events: 1 },
    'instance.getMyAccess': { canOrganize: false, canCreateEvents: false },
    'moderation.isViewerAdmin': false,
    ...overrides,
  };
}

function renderAt(element: React.ReactNode) {
  function Where() {
    const location = useLocation();
    return (
      <div data-testid="where">{`${location.pathname}|${JSON.stringify(location.state)}`}</div>
    );
  }
  return render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={element} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.mocked(useQuery).mockImplementation(((fn: unknown, args?: unknown) =>
    args === 'skip'
      ? undefined
      : results[getFunctionName(fn as FunctionReference<'query'>)]) as typeof useQuery);
  vi.mocked(useInstanceConfig).mockReturnValue({ isSingle: false } as ReturnType<
    typeof useInstanceConfig
  >);
  localStorage.clear();
  resetSelectedEvent();
  role.current = 'participant';
});

describe('DashboardPage', () => {
  it('shows the next bazaar on the roadmap and the own bazaars below it', () => {
    seller();
    renderAt(<DashboardPage />);
    expect(
      within(screen.getByTestId('next-step')).getByRole('heading', { level: 1 })
    ).toBeInTheDocument();
    expect(screen.getByText('3 Artikel angemeldet')).toBeInTheDocument();
    expect(screen.getByText('Verkäufernummer 17')).toBeInTheDocument();
    expect(
      screen.getByText('2 verkauft · 12,50 € Auszahlung · Gebühr bezahlt')
    ).toBeInTheDocument();
    // "Meine Basare" moved here from the search
    expect(screen.getByRole('region', { name: 'Meine Basare' })).toBeInTheDocument();
  });

  it('prints the labels right here, then names the time and place of the hand-in', () => {
    const withTimes = {
      ...kita,
      features: {
        extraDates: [
          {
            kind: 'dropoff',
            label: '',
            start: now + DAY,
            end: now + DAY + 7200_000,
            place: 'Pfarrheim',
          },
        ],
      },
    };
    seller({ 'events.getMyRegisteredEvents': [withTimes] });
    renderAt(<DashboardPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Etiketten drucken' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('3 Etiketten');
    cleanup();

    seller({
      'events.getMyRegisteredEvents': [withTimes],
      'products.getMyProducts': [{ _id: 'p1', eventIds: ['e1'], labelPrintedAt: now }],
    });
    renderAt(<DashboardPage />);
    const step = within(screen.getByTestId('next-step'));
    expect(step.getByRole('heading', { name: 'Artikel abgeben' })).toBeInTheDocument();
    expect(step.getByText(/^Abgabe: .*\(Pfarrheim\)$/)).toBeInTheDocument();
    fireEvent.click(step.getByRole('link', { name: 'Termin ansehen' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/my-bazaars/e1');
  });

  it('sends sellers to their money after the bazaar, until it is paid', () => {
    const over = { ...kita, startDate: now - 2 * DAY, endDate: now - DAY };
    const group = (paid: boolean, payout: number) => ({
      'events.getMyRegisteredEvents': [over],
      'products.getMyProducts': [{ _id: 'p1', eventIds: ['e1'], eventStatus: 'available' }],
      'purchases.getMySales': [{ event: over, paid, items: [{}], totals: { payout } }],
    });
    seller(group(false, 12.5));
    renderAt(<DashboardPage />);
    const step = within(screen.getByTestId('next-step'));
    expect(
      step.getByRole('heading', { name: 'Hol dein Geld und übrige Artikel ab' })
    ).toBeInTheDocument();
    expect(
      step.getByText(
        '1 verkauft · 12,50 € Auszahlung · Frag den Veranstalter, wann du abholen kannst.'
      )
    ).toBeInTheDocument();
    expect(step.getByRole('link', { name: 'Abrechnung ansehen' })).toHaveAttribute(
      'href',
      '/my-sales#e1'
    );
    cleanup();

    seller(group(false, -2));
    renderAt(<DashboardPage />);
    expect(screen.getByRole('heading', { name: 'Bezahle noch deine Gebühr' })).toBeInTheDocument();
    cleanup();

    seller(group(true, 12.5));
    renderAt(<DashboardPage />);
    expect(screen.queryByText('Abrechnung ansehen')).toBeNull();
  });

  const over = { ...kita, startDate: now - 2 * DAY, endDate: now - DAY };
  const owed = (more = {}) => ({
    event: { ...over, ...more },
    paid: false,
    items: [{}],
    totals: { payout: 12.5 },
  });

  it('puts a bazaar close by before the money of the last one, which stays in a note', () => {
    const soon = { ...kita, _id: 'e2', title: 'Herbstbasar', startDate: now + DAY };
    seller({
      'events.getMyRegisteredEvents': [over, soon],
      'purchases.getMySales': [owed()],
    });
    renderAt(<DashboardPage />);
    const step = within(screen.getByTestId('next-step'));
    expect(step.getByRole('heading', { name: 'Artikel anlegen' })).toBeInTheDocument();
    const note = screen.getByTestId('still-open');
    expect(note).toHaveTextContent('Noch offen: 12,50 € vom Kinderbasar');
    expect(within(note).getByRole('link')).toHaveAttribute('href', '/my-sales#e1');
  });

  it('asks for the account where the bazaar pays by transfer', () => {
    seller({
      'events.getMyRegisteredEvents': [over],
      'purchases.getMySales': [owed({ bankTransfer: true })],
      'products.getMyProducts': [],
      'payouts.getMine': { name: 'Erika' },
    });
    renderAt(<DashboardPage />);
    const step = within(screen.getByTestId('next-step'));
    expect(
      step.getByRole('heading', { name: 'Deine Auszahlung ist noch offen' })
    ).toBeInTheDocument();
    expect(step.getByRole('link', { name: 'Auszahlung wählen' })).toBeInTheDocument();
  });

  it('says that everything is handed in, and on sale once it runs', () => {
    const taken = [{ _id: 'p1', eventIds: ['e1'], eventStatus: 'available' }];
    seller({ 'products.getMyProducts': taken, 'purchases.getMySales': [] });
    renderAt(<DashboardPage />);
    let step = within(screen.getByTestId('next-step'));
    expect(step.getByRole('heading', { name: 'Alles abgegeben' })).toBeInTheDocument();
    expect(step.getByRole('link', { name: 'Zum Basar' })).toHaveAttribute('href', '/my-bazaars/e1');
    cleanup();

    seller({
      'events.getMyRegisteredEvents': [{ ...kita, startDate: now - 1000 }],
      'products.getMyProducts': taken,
      'purchases.getMySales': [],
    });
    renderAt(<DashboardPage />);
    step = within(screen.getByTestId('next-step'));
    expect(
      step.getByRole('heading', { name: 'Deine Artikel sind im Verkauf' })
    ).toBeInTheDocument();
    fireEvent.click(step.getByRole('link', { name: 'Meine Artikel ansehen' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/my-products|{"filterEvent":"e1"}');
  });

  it('tells sellers with items there that prices may come down now (#489)', () => {
    const running = {
      ...kita,
      startDate: now - DAY / 24,
      endDate: now + DAY / 24,
      features: { discounts: true, discountStartsAt: now - 1000, maxDiscountPercent: 50 },
    };
    seller({
      'events.getMyRegisteredEvents': [running, { ...running, _id: 'e2', title: 'Ohne Artikel' }],
    });
    renderAt(<DashboardPage />);
    const hint = screen.getByTestId('discount-phase');
    expect(hint).toHaveTextContent(/Rabattphase seit \d+:\d\d Uhr, bis zu 50 %/);
    fireEvent.click(within(hint).getByRole('link', { name: 'Zu meinen Artikeln' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/my-products|{"filterEvent":"e1"}');
  });

  it('leads to the items of that bazaar', () => {
    seller();
    renderAt(<DashboardPage />);
    fireEvent.click(screen.getByRole('link', { name: /^Artikel\b.*3 Artikel angemeldet/ }));
    expect(screen.getByTestId('where')).toHaveTextContent('/my-products|{"filterEvent":"e1"}');
  });

  it('points new sellers to the bazaars', () => {
    seller({ 'events.getMyRegisteredEvents': [], 'purchases.getMySales': [] });
    renderAt(<DashboardPage />);
    expect(
      within(screen.getByTestId('next-step')).getByText('Du bist noch für keinen Basar angemeldet.')
    ).toBeInTheDocument();
    expect(screen.getByText('Noch nichts verkauft')).toBeInTheDocument();
  });

  it('waits for the team while an application runs (#486)', () => {
    const application = (status: string) => ({
      event: { _id: 'e9', title: 'Herbstbasar' },
      status,
      appliedAt: 1,
    });
    const none = { 'events.getMyRegisteredEvents': [], 'purchases.getMySales': [] };
    const applications = 'eventApplications.getMyApplications';
    seller({ ...none, [applications]: [application('declined'), application('open')] });
    renderAt(<DashboardPage />);
    const step = within(screen.getByTestId('next-step'));
    expect(step.getByText(/Deine Bewerbung bei „Herbstbasar“ läuft/)).toBeInTheDocument();
    expect(step.queryByText(/noch für keinen Basar/)).toBeNull();
    fireEvent.click(step.getByRole('link', { name: /Bewerbung ansehen/ }));
    expect(screen.getByTestId('where')).toHaveTextContent('/public-events/e9');
  });

  it('is back at the search after a refusal', () => {
    seller({
      'events.getMyRegisteredEvents': [],
      'purchases.getMySales': [],
      'eventApplications.getMyApplications': [
        { event: { _id: 'e9', title: 'Herbstbasar' }, status: 'declined', appliedAt: 1 },
      ],
    });
    renderAt(<DashboardPage />);
    const step = within(screen.getByTestId('next-step'));
    expect(step.getByText('Du bist noch für keinen Basar angemeldet.')).toBeInTheDocument();
  });

  it('names fees above the takings as fees due, not as a payout below zero', () => {
    seller({
      'purchases.getMySales': [
        { event: kita, paid: false, sellerNumber: 17, items: [{}], totals: { payout: -2.5 } },
      ],
    });
    renderAt(<DashboardPage />);
    expect(screen.getAllByText('1 verkauft · 2,50 € Gebühren offen').length).toBeGreaterThan(0);
    expect(screen.queryByText(/-2,50/)).toBeNull();
  });

  it('counts only the sales of the bazaar on the card, not those of other bazaars', () => {
    const past = { _id: 'old', title: 'Frühjahrsbasar' };
    seller({
      'purchases.getMySales': [
        { event: past, paid: false, items: [{}, {}, {}, {}, {}], totals: { payout: 279 } },
        { event: kita, paid: false, sellerNumber: 17, items: [], totals: { payout: -3 } },
      ],
    });
    renderAt(<DashboardPage />);
    expect(
      screen.getAllByText('Noch nichts verkauft · 3,00 € Gebühren offen').length
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/276,00/)).toBeNull();
  });

  const organizer = (events: Record<string, unknown>[], roles: unknown[] = []) => {
    seller({
      'instance.getMyAccess': { canOrganize: true, canCreateEvents: true },
      'events.getMyEvents': events,
      'eventRoles.getMyRolesForEvents': roles,
      'notifications.getUnreadNoticeCounts': { products: 0, sales: 0, messages: 0, events: 2 },
    });
    role.current = 'organizer';
  };
  const event = (id: string, title: string, inDays: number, extra = {}) => ({
    _id: id,
    title,
    startDate: now + inDays * DAY,
    endDate: now + inDays * DAY + 6 * 3600 * 1000,
    visibility: 'public',
    approvalStatus: 'approved',
    ...extra,
  });

  it('opens the chosen bazaar right away when organizers come to the overview', () => {
    organizer([event('o2', 'Fahrradbörse Ulm', 12), event('o1', kita.title, 3)]);
    renderAt(<DashboardPage />);
    expect(screen.getByTestId('where')).toHaveTextContent('/events/view/o1');
  });

  it('shows organizers their most current event, the others to choose from, the past folded', () => {
    organizer([
      event('o2', 'Fahrradbörse Ulm', 12, { approvalStatus: 'pending' }),
      { ...event('o1', kita.title, 3), coverImage: undefined },
      event('o0', 'Frühjahrsbasar', -60),
    ]);
    renderAt(<AllBazaarsPage />);
    const current = screen.getByTestId('current-event');
    expect(within(current).getByRole('heading', { name: kita.title })).toBeInTheDocument();
    // Approved needs no word next to the phase: only an open approval shows
    expect(within(current).queryByText('Freigegeben')).toBeNull();
    const later = screen.getByRole('heading', { name: 'Weitere Basare' }).closest('section')!;
    expect(within(later).getByText('Fahrradbörse Ulm')).toBeInTheDocument();
    expect(within(later).getByText('Freigabe ausstehend')).toBeInTheDocument();
    // Past events stay folded until asked for
    expect(screen.queryByText('Frühjahrsbasar')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Vergangene Basare (1)' }));
    expect(screen.getByText('Frühjahrsbasar')).toBeInTheDocument();
    // Opening the overview clears the organizer's menu marker
    expect(markSeen).toHaveBeenCalledWith({ area: 'events' });
    // Only this role
    expect(screen.queryByRole('heading', { name: 'So geht es weiter' })).toBeNull();
    fireEvent.click(within(current).getByRole('button', { name: 'Verwalten' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/events/view/o1');
  });

  it('opens the selected bazaar from anywhere on its card (#299)', () => {
    organizer([event('o1', kita.title, 3)]);
    renderAt(<AllBazaarsPage />);
    const current = screen.getByTestId('current-event');
    fireEvent.click(within(current).getByRole('link', { name: kita.title }));
    expect(screen.getByTestId('where')).toHaveTextContent('/events/view/o1');
  });

  it('opens another event from the overview', () => {
    organizer([event('o1', kita.title, 3), event('o2', 'Fahrradbörse Ulm', 12)]);
    renderAt(<AllBazaarsPage />);
    const later = screen.getByRole('heading', { name: 'Weitere Basare' }).closest('section')!;
    fireEvent.click(within(later).getByRole('button', { name: 'Verwalten' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/events/view/o2');
  });

  it('keeps an event chosen before, e.g. by opening its page', () => {
    selectEvent('o0');
    organizer([event('o1', kita.title, 3), event('o0', 'Frühjahrsbasar', -60)]);
    renderAt(<AllBazaarsPage />);
    const current = screen.getByTestId('current-event');
    expect(within(current).getByRole('heading', { name: 'Frühjahrsbasar' })).toBeInTheDocument();
    // The chosen one is "selected", its state comes from start and end (#299)
    expect(within(current).getByText('Ausgewählter Basar')).toBeInTheDocument();
    expect(within(current).getByText('Beendet')).toBeInTheDocument();
    expect(within(current).queryByText('Läuft gerade')).toBeNull();
  });

  it('tells upcoming, running and ended bazaars apart (#299)', () => {
    selectEvent('run');
    organizer([
      { ...event('run', 'Läuft heute', 0), startDate: now - 3600_000, endDate: now + 3600_000 },
      event('soon', 'Bald', 5),
      // Started long ago, over since yesterday: never "running" again
      event('over', 'Vorbei', -1),
    ]);
    renderAt(<AllBazaarsPage />);
    const current = screen.getByTestId('current-event');
    expect(within(current).getByText('Läuft gerade')).toBeInTheDocument();
    const later = screen.getByRole('heading', { name: 'Weitere Basare' }).closest('section')!;
    expect(within(later).getByText('Demnächst')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Vergangene Basare (1)' }));
    const past = screen.getByText('Vorbei').closest('li')!;
    expect(within(past).getByText('Beendet')).toBeInTheDocument();
    expect(within(past).queryByText('Läuft gerade')).toBeNull();
  });

  it('counts what still needs a label, and leaves it to a team that prints', () => {
    seller();
    const { unmount } = renderAt(<DashboardPage />);
    const title = () => within(screen.getByTestId('next-step')).getByRole('heading').textContent;
    expect(title()).toBe('2 Artikel brauchen noch ein Etikett');
    unmount();
    seller({
      'products.getMyProducts': [
        { _id: 'p1', eventIds: ['e1'], teamPrints: true },
        { _id: 'p2', eventIds: ['e1'], teamPrints: true },
      ],
    });
    renderAt(<DashboardPage />);
    expect(title()).toBe('Artikel abgeben');
    const band = within(screen.getByTestId('next-step'));
    expect(band.getByText(/^Das Team druckt deine Etiketten/)).toBeInTheDocument();
    expect(band.queryByRole('button', { name: 'Etiketten drucken' })).not.toBeInTheDocument();
  });

  it('speaks of setup at a direct sale (#299)', () => {
    seller({
      'events.getMyRegisteredEvents': [
        {
          ...kita,
          features: { directSale: true },
          sellerLogistics: { dropoffStart: kita.startDate - 3600_000 },
        },
      ],
    });
    renderAt(<DashboardPage />);
    expect(
      within(screen.getByTestId('next-step')).getByRole('heading', {
        name: /brauch(t|en) noch ein Etikett/,
      })
    ).toBeInTheDocument();
    expect(within(screen.getByTestId('next-step')).getByText(/^Aufbau: /)).toBeInTheDocument();
    expect(screen.queryByText(/^Abgabe: /)).toBeNull();
  });

  it('shows why an event was rejected and where one only helps', () => {
    organizer(
      [event('o1', kita.title, 3, { approvalStatus: 'rejected', rejectionReason: 'Kein Basar' })],
      [{ eventId: 'o1', roles: ['coorganizer'] }]
    );
    renderAt(<AllBazaarsPage />);
    const current = screen.getByTestId('current-event');
    expect(within(current).getAllByText('Abgelehnt')).toHaveLength(2);
    expect(within(current).getByText('Kein Basar')).toBeInTheDocument();
    expect(within(current).getByText('Helfer')).toBeInTheDocument();
  });

  it('folds many upcoming events', () => {
    organizer(
      Array.from({ length: 6 }, (_, i) =>
        event(`o${i}`, `Basar ${i}`, i + 1, { visibility: 'logged-in' })
      )
    );
    renderAt(<AllBazaarsPage />);
    const later = screen.getByRole('heading', { name: 'Weitere Basare' }).closest('section')!;
    expect(within(later).getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(within(later).getByRole('button', { name: 'Alle 5 anzeigen' }));
    expect(within(later).getAllByRole('listitem')).toHaveLength(5);
    // Events that are not public need no approval
    expect(screen.queryByText('Freigegeben')).toBeNull();
  });

  it('invites organizers without events to create one', () => {
    organizer([]);
    renderAt(<AllBazaarsPage />);
    expect(screen.getByText('Dein erster Basar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Neuer Basar' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/events/new');
  });

  it('leads back to a bazaar saved half way, above the others', () => {
    organizer([event('o1', kita.title, 3)]);
    results['events.getMyEventDraft'] = {
      draft: { values: { title: 'Herbstbasar' }, step: 2 },
      updatedAt: now,
    };
    renderAt(<AllBazaarsPage />);
    const draft = screen.getByTestId('event-draft');
    expect(within(draft).getByText('Herbstbasar')).toBeInTheDocument();
    expect(within(draft).getByText('Entwurf')).toBeInTheDocument();
    fireEvent.click(within(draft).getByRole('button', { name: 'Weiter bearbeiten' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/events/new');
  });

  it('shows a draft without title to organizers without events', () => {
    organizer([]);
    results['events.getMyEventDraft'] = { draft: { values: { title: ' ' } }, updatedAt: now };
    renderAt(<AllBazaarsPage />);
    expect(screen.getByText('Basar ohne Titel')).toBeInTheDocument();
    expect(screen.queryByText('Dein erster Basar')).toBeNull();
  });

  it('shows the demo note in the overview instead of a banner', () => {
    seller({ 'featureFlags.get': { is_demo_mode: true }, 'users.viewer': { _id: 'u1' } });
    renderAt(<DashboardPage />);
    expect(screen.getByText(/Demo-Modus/)).toBeInTheDocument();
  });

  it('waits for the account', () => {
    seller({ 'users.viewer': undefined });
    renderAt(<DashboardPage />);
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('falls back to selling when the account has no organizer access', () => {
    seller();
    role.current = 'organizer';
    renderAt(<DashboardPage />);
    expect(screen.getByRole('heading', { name: 'So geht es weiter' })).toBeInTheDocument();
  });

  it('shows admins the admin overview', () => {
    seller({ 'moderation.isViewerAdmin': true });
    role.current = 'administrator';
    renderAt(<DashboardPage />);
    expect(screen.getByRole('heading', { name: 'Admin-Übersicht' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'So geht es weiter' })).toBeNull();
  });

  it('speaks of the current bazaar on a self-hosted instance', () => {
    seller({ 'events.getMyRegisteredEvents': [] });
    vi.mocked(useInstanceConfig).mockReturnValue({ isSingle: true } as ReturnType<
      typeof useInstanceConfig
    >);
    renderAt(<DashboardPage />);
    expect(
      within(screen.getByTestId('next-step')).getByText(
        'Du bist noch nicht für den aktuellen Basar angemeldet.'
      )
    ).toBeInTheDocument();
    // No marketing pages there
    expect(screen.queryByText('Mehr über BazarPro')).toBeNull();
  });
});

describe('HomePage', () => {
  const landing = <p>Landingpage</p>;

  it('shows visitors the landing page and signed-in users the overview', () => {
    seller();
    vi.mocked(useAuthState).mockReturnValue({ isLoading: false, isAuthenticated: false });
    renderAt(<HomePage landing={landing} />);
    expect(screen.getByText('Landingpage')).toBeInTheDocument();
  });

  it('remembers the sign-in, so returning users see no landing page while loading', async () => {
    seller();
    vi.mocked(useAuthState).mockReturnValue({ isLoading: false, isAuthenticated: true });
    renderAt(<HomePage landing={landing} />);
    // The overview is its own chunk
    expect(await screen.findByTestId('next-step')).toBeInTheDocument();
    expect(localStorage.getItem('bazarpro.signedIn')).toBe('1');

    vi.mocked(useAuthState).mockReturnValue({ isLoading: true, isAuthenticated: false });
    renderAt(<HomePage landing={landing} />);
    expect(screen.queryByText('Landingpage')).toBeNull();
  });
});
