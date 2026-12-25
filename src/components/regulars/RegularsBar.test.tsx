import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { useOptionalQuery } from '../../lib/api/react';
import type { Id, InvitationStatus } from '../../lib/api/types';
import { RegularsBar } from './RegularsBar';

vi.mock('../../lib/api/react', () => ({ useOptionalQuery: vi.fn() }));

function show(statuses: InvitationStatus[], props: { openOnly?: boolean; offer?: boolean }) {
  vi.mocked(useOptionalQuery).mockReturnValue({
    entries: statuses.map((status, index) => ({ _id: String(index), email: '', status })),
    canSend: true,
    remindable: 0,
  });
  render(
    <MemoryRouter>
      <RegularsBar eventId={'event1' as Id<'events'>} {...props} />
    </MemoryRouter>
  );
  return screen.queryByRole('link');
}

it('offers the import to a bazaar without sellers and without a list', () => {
  const link = show([], { openOnly: true, offer: true });
  expect(link).toHaveTextContent('Schon eine Verkäuferliste?');
  expect(link).toHaveAttribute('href', '/events/view/event1/regulars');
});

it('says nothing without a list once somebody sells', () => {
  expect(show([], { openOnly: true })).toBeNull();
});

it('shows the list instead of the offer', () => {
  const link = show(['waiting', 'joined'], { openOnly: true, offer: true });
  expect(link).toHaveTextContent('1 Person wartet auf die Einladung');
  expect(link).not.toHaveTextContent('Verkäuferliste');
});

it('leaves the overview when nobody waits', () => {
  expect(show(['invited', 'joined'], { openOnly: true, offer: true })).toBeNull();
});
