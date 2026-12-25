import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../lib/api/functions';
import { useMutation, useQuery } from '../../lib/api/react';
import type { Doc, Id } from '../../lib/api/types';
import { EntryPage } from '../../pages/public/slots/EntryPage';
import { SlotBookingPage } from '../../pages/public/slots/SlotBookingPage';
import { EventSchedule } from './EventSchedule';
import { SellerSlots } from './SellerSlots';
import { SlotPlanner } from './SlotPlanner';

const reserveSlot = vi.fn();
vi.mock('../../lib/api/react', () => ({
  useQuery: vi.fn(),
  useMutation: vi.fn(),
  useConnected: () => true,
  useApiClient: () => ({ reserveSlot, query: vi.fn() }),
  useAuthState: () => ({ isLoading: false, isAuthenticated: false }),
}));

const at = (iso: string) => Date.parse(iso);
const event = {
  _id: 'basar' as Id<'events'>,
  title: 'Herbstbasar',
  location: 'Ulm',
  startDate: at('2099-10-10T10:00+02:00'),
  endDate: at('2099-10-10T14:00+02:00'),
  features: { timeSlots: true },
};
const slot = (id: string, purpose: string, hour: number, free: number) => ({
  _id: id,
  purpose,
  start: at(`2099-10-10T${String(hour).padStart(2, '0')}:00+02:00`),
  end: at(`2099-10-10T${String(hour).padStart(2, '0')}:30+02:00`),
  free,
});
const teamSlot = (id: string, purpose: string, hour: number, taken: number) => ({
  ...slot(id, purpose, hour, 0),
  capacity: 10,
  taken,
  arrived: 0,
  bookings: taken,
  unreachable: 0,
});

let answers: Record<string, unknown>;
const mutations: Record<string, ReturnType<typeof vi.fn>> = {};
const called = (name: string) => (mutations[name] ??= vi.fn().mockResolvedValue(null));

beforeEach(() => {
  answers = {
    'eventRoles.getMyRolesForEvent': ['organizer'],
    'eventRoles.getMyPermissionsForEvent': ['intake', 'sale', 'return'],
  };
  Object.values(mutations).forEach((mutation) => mutation.mockClear());
  reserveSlot.mockReset().mockResolvedValue(undefined);
  vi.mocked(useMutation).mockImplementation(((ref: unknown) =>
    called(getFunctionName(ref))) as unknown as typeof useMutation);
  vi.mocked(useQuery).mockImplementation(((ref: unknown, args: unknown) =>
    args === 'skip' ? undefined : answers[getFunctionName(ref)]) as typeof useQuery);
});

describe('EventSchedule', () => {
  const show = (shown = event, isSeller = false) =>
    render(<EventSchedule event={shown} isSeller={isSeller} />, { wrapper: MemoryRouter });

  it('is not there for a bazaar with nothing but its own time', () => {
    answers['slots.forEvent'] = { slots: [], mine: [] };
    expect(show().container).toBeEmptyDOMElement();
  });

  it('lists further dates with their place, without a way to book them', () => {
    const extraDates = [
      {
        label: 'Kuchenannahme',
        start: at('2099-10-09T17:00+02:00'),
        end: at('2099-10-09T18:00+02:00'),
        place: 'Foyer',
      },
    ];
    show({ ...event, features: { timeSlots: false, extraDates } } as typeof event);
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)[0]).toBe(
      'Freitag, 9. Oktober 2099Kuchenannahme17:00–18:00 UhrFoyer'
    );
    expect(screen.getByText('Samstag, 10. Oktober 2099')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('leads to the entry; the slots of sellers are on top of the page', () => {
    answers['slots.forEvent'] = {
      slots: [slot('a', 'entry', 10, 3), slot('b', 'dropoff', 8, 3)],
      mine: [],
    };
    show(event, true);
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Einlass reservieren' })).toHaveAttribute(
      'href',
      '/public-events/basar/entry'
    );
  });
});

describe('SellerSlots', () => {
  const show = (excluded = false) =>
    render(<SellerSlots event={event} excluded={excluded} />, { wrapper: MemoryRouter });
  const slots = [slot('a', 'dropoff', 8, 0), slot('b', 'dropoff', 9, 2)];

  it('books a free slot with one tap; a full one cannot be chosen', async () => {
    answers['slots.forEvent'] = { slots, mine: [] };
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Abgabe: Zeit wählen' }));
    expect(screen.getByRole('button', { name: /8:00–8:30/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /9:00–9:30/ }));
    await waitFor(() =>
      expect(called('slots.book')).toHaveBeenCalledWith({ eventId: 'basar', slotId: 'b' })
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: /9:00–9:30/ })).toBeNull());
  });

  it('leads from the pickup to the pass for somebody else (#491)', () => {
    answers['slots.forEvent'] = { slots: [...slots, slot('c', 'pickup', 15, 2)], mine: [] };
    show();
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/my-products/leftovers?event=basar',
    ]);
  });

  it('shows the booked time and cancels it after asking', async () => {
    answers['slots.forEvent'] = {
      slots,
      mine: [{ _id: 'mine', slotId: 'a', purpose: 'dropoff', arrived: false }],
    };
    show();
    expect(screen.getByText('Samstag, 10. Oktober 2099, 8:00–8:30 Uhr')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Abgabe absagen' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Absagen' })
    );
    await waitFor(() =>
      expect(called('slots.cancel')).toHaveBeenCalledWith({ eventId: 'basar', bookingId: 'mine' })
    );
  });

  it('lets nobody change anything who was there', () => {
    answers['slots.forEvent'] = {
      slots,
      mine: [{ _id: 'mine', slotId: 'a', purpose: 'dropoff', arrived: true }],
    };
    show();
    expect(screen.getByText('Du warst da')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers nothing to an excluded seller', () => {
    answers['slots.forEvent'] = { slots, mine: [] };
    expect(show(true).container).toBeEmptyDOMElement();
  });
});

describe('EntryPage', () => {
  const show = () =>
    render(
      <MemoryRouter initialEntries={['/public-events/basar/entry']}>
        <Routes>
          <Route path="/public-events/:eventId/entry" element={<EntryPage />} />
        </Routes>
      </MemoryRouter>
    );

  it('reserves for a family without an account', async () => {
    answers['slots.entry'] = {
      event: { ...event, place: 'Ulm' },
      slots: [slot('a', 'entry', 10, 2), slot('b', 'entry', 11, 8)],
    };
    show();
    const submit = screen.getByRole('button', { name: 'Platz reservieren' });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Mia Beck ' } });
    fireEvent.change(screen.getByLabelText('E-Mail'), { target: { value: 'mia@example.org' } });
    fireEvent.click(submit);
    expect(await screen.findByText('Wähle zuerst eine Zeit.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Wie viele Personen?'), { target: { value: '4' } });
    expect(screen.getByRole('button', { name: /10:00–10:30/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /11:00–11:30/ }));
    fireEvent.click(submit);
    const heading = await screen.findByRole('heading', { name: 'Schau in dein Postfach' });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(reserveSlot).toHaveBeenCalledWith({
      eventId: 'basar',
      slotId: 'b',
      name: 'Mia Beck',
      email: 'mia@example.org',
      places: 4,
      locale: 'de',
    });
  });

  it('says so when there is nothing to reserve', () => {
    answers['slots.entry'] = null;
    show();
    expect(screen.getByText('Hier gibt es nichts zu reservieren')).toBeInTheDocument();
  });
});

describe('SlotBookingPage', () => {
  it('asks to confirm before it shows a code', () => {
    answers['slots.byToken'] = {
      ...slot('a', 'entry', 10, 0),
      name: 'Mia Beck',
      places: 2,
      confirmBy: Date.now() + 60_000,
      arrived: false,
      event: { ...event, place: 'Ulm' },
    };
    render(
      <MemoryRouter initialEntries={['/slot/geheim']}>
        <Routes>
          <Route path="/slot/:token" element={<SlotBookingPage />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.queryByText('Dein Code')).not.toBeInTheDocument();
    expect(called('slots.confirm')).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reservierung bestätigen' }));
    expect(called('slots.confirm')).toHaveBeenCalledWith({ token: 'geheim' });
  });

  it('shows the code and cancels only by the button', async () => {
    answers['slots.byToken'] = {
      ...slot('a', 'entry', 10, 0),
      name: 'Mia Beck',
      places: 2,
      code: 'AB23CD',
      arrived: false,
      event: { ...event, place: 'Ulm' },
    };
    render(
      <MemoryRouter initialEntries={['/slot/geheim']}>
        <Routes>
          <Route path="/slot/:token" element={<SlotBookingPage />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByText('AB23CD')).toBeInTheDocument();
    expect(called('slots.cancelByToken')).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reservierung absagen' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reservierung absagen' })
    );
    expect(await screen.findByText('Deine Reservierung ist abgesagt')).toBeInTheDocument();
    expect(called('slots.cancelByToken')).toHaveBeenCalledWith({ token: 'geheim' });
  });
});

describe('SlotPlanner', () => {
  const show = () =>
    render(<SlotPlanner event={event as unknown as Doc<'events'>} />, { wrapper: MemoryRouter });

  it('creates slots with a preview and refuses the same time twice', async () => {
    answers['slots.overview'] = [teamSlot('a', 'entry', 11, 0)];
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Zeitfenster anlegen: Einlass' }));
    const dialog = within(screen.getByRole('dialog'));
    // More slots: the day after the last ones
    expect(dialog.getByLabelText('Tag')).toHaveValue('2099-10-11');
    expect(dialog.getByRole('status')).toHaveTextContent('8 Zeitfenster, zusammen 80 Plätze');
    fireEvent.change(dialog.getByLabelText('Tag'), { target: { value: '2099-10-10' } });
    expect(dialog.getByRole('status')).toHaveTextContent('gibt es schon Zeitfenster');
    expect(dialog.getByRole('button', { name: /anlegen/ })).toBeDisabled();
    fireEvent.change(dialog.getByLabelText('Von'), { target: { value: '12:00' } });
    fireEvent.change(dialog.getByLabelText('Dauer'), { target: { value: '60' } });
    fireEvent.click(dialog.getByRole('button', { name: '2 Zeitfenster anlegen' }));
    await waitFor(() => expect(called('slots.add')).toHaveBeenCalled());
    expect(called('slots.add').mock.calls[0][0]).toMatchObject({
      purpose: 'entry',
      capacity: 10,
      slots: [{ start: at('2099-10-10T12:00+02:00') }, { end: at('2099-10-10T14:00+02:00') }],
    });
  });

  it('lists a place held for an address nobody confirmed, which can be freed', async () => {
    const taken = teamSlot('a', 'entry', 11, 1);
    answers['slots.overview'] = [{ ...taken, bookings: 0 }];
    answers['slots.bookings'] = [
      {
        ...taken,
        _id: 'held',
        slotId: 'a',
        name: 'Nina',
        places: 1,
        confirmBy: at('2099-10-01T15:12+02:00'),
      },
    ];
    show();
    fireEvent.click(screen.getByRole('button', { name: /11:00/ }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('Noch nicht bestätigt')).toBeInTheDocument();
    expect(dialog.getByText(/Bis 15:12 Uhr gehalten/)).toBeInTheDocument();
    expect(dialog.queryByText('Noch keine Buchungen')).toBeNull();
    expect(dialog.queryByRole('button', { name: 'Nina ist da' })).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'Buchung von Nina löschen' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Buchung löschen' })
    );
    await waitFor(() =>
      expect(called('slots.removeBooking')).toHaveBeenCalledWith({
        eventId: 'basar',
        bookingId: 'held',
      })
    );
  });

  it('says who gets a mail and whom to tell before a booked slot is deleted', () => {
    answers['slots.overview'] = [{ ...teamSlot('a', 'entry', 11, 3), unreachable: 1 }];
    answers['slots.bookings'] = [];
    show();
    fireEvent.click(screen.getByRole('button', { name: /11:00–11:30/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Zeitfenster löschen' }));
    const confirm = within(screen.getByRole('alertdialog'));
    expect(confirm.getByText(/3 Buchungen entfallen/)).toBeInTheDocument();
    expect(confirm.getByText(/1 Buchung ist ohne E-Mail-Adresse/)).toBeInTheDocument();
  });

  it('shows helpers only what they have rights for', () => {
    answers['eventRoles.getMyRolesForEvent'] = ['coorganizer'];
    answers['eventRoles.getMyPermissionsForEvent'] = ['sale'];
    answers['slots.overview'] = [teamSlot('a', 'dropoff', 9, 3)];
    show();
    expect(screen.queryByRole('button', { name: /anlegen/ })).toBeNull();
    expect(screen.queryByText('Einlass')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /9:00–9:30/ }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText(/sehen nur Helfer/)).toBeInTheDocument();
    expect(dialog.queryByRole('button', { name: 'Zeitfenster löschen' })).toBeNull();
  });
});
