import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Id } from '../../lib/api/types';
import { FoundBookings } from './FoundBookings';

const answer = vi.hoisted(() => ({ value: undefined as unknown, failed: false }));
vi.mock('../../lib/api/react', () => ({
  useQueryResult: () => answer,
  useMutation: () => vi.fn(),
}));

const show = (next: Partial<typeof answer>) => {
  Object.assign(answer, { value: undefined, failed: false }, next);
  render(
    <FoundBookings eventId={'e1' as Id<'events'>} search={{ text: 'AB23CD' }} directSale={false} />
  );
};

it('says that nothing was found only when the backend said so', () => {
  show({ value: [] });
  expect(screen.getByText('Keine Buchung gefunden')).toBeInTheDocument();
});

it('does not turn anybody away when the lookup failed', () => {
  show({ failed: true });
  expect(screen.queryByText('Keine Buchung gefunden')).toBeNull();
  expect(screen.getByText(/ließen sich gerade nicht abfragen/)).toBeInTheDocument();
});
