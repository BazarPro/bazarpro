import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicReservation } from '../../lib/api/types';
import { MyReservationPage, MyReservationsPage } from './MyReservationsPage';

const answers = vi.hoisted(() => new Map<string, unknown>());
vi.mock('../../lib/api/react', () => ({
  useQuery: (query: { name: string }) => answers.get(query.name),
  useMutation: () => vi.fn(),
}));
vi.mock('../../lib/api/functions', () => ({
  api: {
    reservations: {
      getMine: { name: 'getMine' },
      getMyReservation: { name: 'getMyReservation' },
      confirm: {},
      cancel: {},
    },
  },
}));
vi.mock('../../components/seo/Seo', () => ({ Seo: () => null }));
vi.mock('../../components/navigation/BackButton', () => ({ BackButton: () => null }));

const HOUR = 3_600_000;
const now = Date.now();
const entry = {
  _id: 'r1',
  status: 'confirmed',
  number: 7,
  itemCount: 2,
  eventTitle: 'Herbstbasar',
  startDate: now,
  endDate: now + HOUR,
  pickupUntil: now + HOUR,
};
const pickedUp: PublicReservation = {
  status: 'pickedUp',
  number: 7,
  name: 'Erika Muster',
  confirmBy: now,
  pickupUntil: now + HOUR,
  event: { _id: 'e1' as never, title: 'Herbstbasar', place: 'Halle', startDate: now, endDate: now },
  items: [
    { title: 'Kinderwagen', releasedAs: 'pickedUp' },
    { title: 'Dreirad', releasedAs: 'closed' },
  ],
  total: 0,
  receipt: {
    number: 'B-12',
    soldAt: now,
    paymentMethod: 'card',
    items: [{ title: 'Kinderwagen', amount: 45, directSale: false }],
    total: 45,
  },
};

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/my-reservations" element={<MyReservationsPage />} />
        <Route path="/my-reservations/:reservationId" element={<MyReservationPage />} />
      </Routes>
    </MemoryRouter>
  );

describe('my reservations', () => {
  beforeEach(() => answers.clear());

  it('shows the pickup number of an open one, and that one is over', () => {
    answers.set('getMine', [entry, { ...entry, _id: 'r2', number: 3, status: 'pickedUp' }]);
    open('/my-reservations');
    const [first, second] = screen.getAllByRole('link');
    expect(first).toHaveTextContent('7');
    expect(first).toHaveTextContent('Reserviert');
    expect(second).toHaveTextContent('Abgeholt');
    expect(second).not.toHaveTextContent('Nr.');
  });

  it('says how it works while there is none', () => {
    answers.set('getMine', []);
    open('/my-reservations');
    expect(screen.getByText('Du hast noch nichts reserviert')).toBeInTheDocument();
  });

  it('shows the receipt, and apart from it what was not taken', () => {
    answers.set('getMyReservation', pickedUp);
    open('/my-reservations/r1');
    expect(screen.getByRole('region', { name: 'Dein Beleg' })).toHaveTextContent(
      /B-12.*Kinderwagen.*45,00 €.*Mit Karte bezahlt am/
    );
    expect(screen.getAllByText('Kinderwagen')).toHaveLength(1);
    expect(screen.getByText('Nicht mitgenommen')).toBeInTheDocument();
    expect(screen.getByText('Dreirad')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /stornieren/ })).not.toBeInTheDocument();
  });

  it('knows nothing about one of somebody else', () => {
    answers.set('getMyReservation', null);
    open('/my-reservations/r9');
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });
});
