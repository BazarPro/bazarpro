import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../../lib/api/functions';
import { useQuery } from '../../../lib/api/react';
import { MyBazaarsPage } from './MyBazaarsPage';

const screenSize = vi.hoisted(() => ({ wide: false }));
vi.mock('../../../hooks/useMediaQuery', () => ({ useMediaQuery: () => screenSize.wide }));
vi.mock('../../../lib/api/react', () => {
  const useQuery = vi.fn();
  return {
    useQuery,
    useOptionalQuery: useQuery,
    useMutation: () => vi.fn().mockResolvedValue({}),
    useAuthState: () => ({ isAuthenticated: true }),
  };
});
vi.mock('../../../components/ui/image-with-fallback', () => ({ ImageWithFallback: () => null }));
vi.mock('../../../context/UserRoleContext', () => ({ useUserRole: () => ({ role: null }) }));
vi.mock('./BazaarMessages', () => ({ BazaarMessages: () => <p>Die Nachrichten</p> }));
vi.mock('./BazaarSettings', () => ({ BazaarSettings: () => <p>Die Einstellungen</p> }));
vi.mock('./useOpenSettings', () => ({ useOpenSettings: () => ['payout'] }));

const DAY = 86_400_000;
const event = (id: string, title: string, inDays: number) => ({
  _id: id,
  title,
  location: 'Halle',
  startDate: Date.now() + inDays * DAY,
  endDate: Date.now() + inDays * DAY + 3_600_000,
});
let answers: Record<string, unknown>;

function Address() {
  const { pathname, search, hash } = useLocation();
  return <output data-testid="address">{`${pathname}${search}${hash}`}</output>;
}
function show(path = '/my-bazaars') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Address />
      <Routes>
        <Route path="/my-bazaars/:eventId?" element={<MyBazaarsPage />} />
      </Routes>
    </MemoryRouter>
  );
}
const list = () => within(screen.getByRole('navigation', { name: 'Meine Basare' }));

beforeEach(() => {
  screenSize.wide = false;
  answers = {
    'events.getMyRegisteredEvents': [
      event('old', 'Frühjahrsbasar', -90),
      event('late', 'Skibasar', 40),
      event('next', 'Herbstbasar', 5),
    ],
    'eventExclusions.getMyExcludedEvents': [],
    'events.getMyEvents': [event('help', 'Radbörse', 20), event('own', 'Mein Basar', 1)],
    'eventRoles.getMyRolesForEvents': [
      { eventId: 'help', roles: ['coorganizer'] },
      { eventId: 'own', roles: ['organizer'] },
    ],
    'purchases.getMySales': [
      { event: { _id: 'old' }, items: [{}, {}, {}], totals: { revenue: 45, payout: 40.5 } },
    ],
    'events.getMyProductCountForEvent': 12,
    'broadcasts.getMyUnreadMessages': { late: { count: 2, since: 1 } },
  };
  vi.mocked(useQuery).mockImplementation(((fn: never, args: unknown) =>
    args === 'skip' ? undefined : answers[getFunctionName(fn)]) as never);
});

describe('the mailbox', () => {
  it('lists where one sells or helps, the next first, not the bazaars one runs', () => {
    show();
    const rows = list()
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatch(/^Herbstbasar/);
    expect(rows[1]).toMatch(/^Radbörse.*du hilfst mit/);
    expect(rows[2]).toMatch(/^Skibasar.*2 neue Nachrichten/);
    expect(rows[3]).toMatch(/^Frühjahrsbasar.*vorbei/);
    // On a phone the list is a page of its own
    expect(screen.queryByText('Die Nachrichten')).toBeNull();
  });

  it('opens a bazaar with its messages; what is open leads to the setting', () => {
    show();
    fireEvent.click(list().getByRole('link', { name: /Herbstbasar/ }));
    expect(screen.getByText('Die Nachrichten')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Bar oder Überweisung wählen' }));
    expect(screen.getByTestId('address')).toHaveTextContent('/my-bazaars/next#auszahlung');
    expect(screen.getByText('Die Einstellungen')).toBeInTheDocument();
  });

  it('shows the bazaar with news beside the list on a wide screen', () => {
    screenSize.wide = true;
    show();
    expect(screen.getByRole('heading', { name: 'Skibasar' })).toBeInTheDocument();
    expect(list().getByRole('link', { name: /Skibasar/ })).toHaveAttribute('aria-current', 'page');
  });

  it('says so when somebody opens a bazaar they are not part of', () => {
    show('/my-bazaars/other');
    expect(screen.getByText('Hier machst du nicht mit')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Zur Basar-Seite' })).toHaveAttribute(
      'href',
      '/public-events/other'
    );
  });

  it('shows how much is sold, in the list and at the bazaar, with a link to the sales', () => {
    show();
    expect(list().getByRole('link', { name: /Frühjahrsbasar/ })).toHaveTextContent(
      '3 verkauft · du bekommst 40,50 €'
    );
    expect(list().getByRole('link', { name: /Herbstbasar/ })).not.toHaveTextContent('verkauft');
    fireEvent.click(list().getByRole('link', { name: /Frühjahrsbasar/ }));
    const sales = screen.getByRole('link', { name: /3 von 12 Artikeln verkauft/ });
    expect(sales).toHaveTextContent('Du bekommst 40,50 €');
    expect(sales).toHaveAttribute('href', '/my-sales#old');
  });

  it('says nothing of sales before the bazaar', () => {
    show('/my-bazaars/next');
    expect(screen.queryByText(/verkauft/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Meine Verkäufe' })).toBeInTheDocument();
  });
});
