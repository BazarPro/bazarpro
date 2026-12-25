import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../../../lib/api/functions';
import type { Id } from '../../../../lib/api/types';
import { PublicProductOffer } from './PublicProductOffer';

const results = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock('../../../../lib/api/react', () => ({
  useQuery: (fn: unknown) => results[getFunctionName(fn)],
  useMutation: () => vi.fn(),
}));

const show = (agreedWithOther: boolean, myOffer: unknown = null) => {
  results['offers.isAgreedWithOther'] = agreedWithOther;
  results['offers.getMyOfferForProduct'] = myOffer;
  render(
    <MemoryRouter>
      <PublicProductOffer
        productId={'p1' as Id<'products'>}
        currentPrice={20}
        eventTitle="Basar"
        isLoggedIn
      />
    </MemoryRouter>
  );
};

describe('PublicProductOffer', () => {
  it('shows the form while no price is agreed', () => {
    show(false);
    expect(screen.getByRole('button', { name: 'Vorschlag senden' })).toBeInTheDocument();
  });

  it('says so instead when the seller accepted the offer of someone else', () => {
    show(true, { _id: 'o1', amount: 15, status: 'rejected' });
    expect(screen.getByText(/schon ein Preis mit jemand anderem vereinbart/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
