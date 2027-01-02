import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../../lib/api/functions';
import { useOptionalQuery, useQuery } from '../../../lib/api/react';
import type { Doc } from '../../../lib/api/types';
import { UpcomingPayout } from './UpcomingPayout';

vi.mock('../../../lib/api/react', () => ({ useQuery: vi.fn(), useOptionalQuery: vi.fn() }));

const event = {
  _id: 'e1',
  title: 'Kinderbasar',
  startDate: Date.UTC(2027, 2, 13, 9),
  commission: 10,
  features: { intakeFee: 0.5 },
} as unknown as Doc<'events'>;
const club = {
  ...event,
  features: {
    feeGroups: [{ id: 'club', label: 'Verein', commission: 0, assignment: 'selfDeclared' }],
  },
} as unknown as Doc<'events'>;
const items = [
  { price: 10, eventIds: ['e1'] },
  { price: 5.5, eventIds: ['e1', 'e2'] },
  { price: 99, eventIds: ['e2'] },
  { price: 50, eventIds: ['e1'], sold: true },
  { price: 20, eventIds: ['e1'], eventStatus: 'rejected' },
];

describe('what a seller can get at most', () => {
  let mine: unknown;
  beforeEach(() => {
    mine = null;
    vi.mocked(useQuery).mockImplementation(((fn: never) =>
      getFunctionName(fn) === 'products.getMyProducts' ? items : undefined) as never);
    vi.mocked(useOptionalQuery).mockImplementation(((_fn: never, args: unknown) =>
      args === 'skip' ? undefined : mine) as never);
  });

  it('counts the own items at this bazaar, less the fees', () => {
    render(<UpcomingPayout event={event} />);
    expect(screen.getByRole('heading')).toHaveTextContent('Du bekommst bis zu 12,95 €');
    expect(screen.getByText(/Wenn alle deine 2 Artikel/)).toBeInTheDocument();
  });

  it('takes the fees of the own group, and waits until they are known', () => {
    mine = undefined;
    const { rerender } = render(<UpcomingPayout event={club} />);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    mine = { applied: 'club' };
    rerender(<UpcomingPayout event={club} />);
    expect(screen.getByRole('heading')).toHaveTextContent('bis zu 15,50 €');
    mine = null;
    rerender(<UpcomingPayout event={club} />);
    expect(screen.getByRole('heading')).toHaveTextContent('bis zu 13,95 €');
  });

  it('says nothing without items', () => {
    render(<UpcomingPayout event={{ ...event, _id: 'e9' } as never} />);
    expect(screen.queryByTestId('upcoming-payout')).not.toBeInTheDocument();
  });
});
