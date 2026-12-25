import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../../../lib/api/functions';
import type { Id } from '../../../../lib/api/types';
import { PublicProductOffer } from './PublicProductOffer';

const send = vi.hoisted(() => vi.fn(async () => 'o1'));
const results = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock('../../../../lib/api/react', () => ({
  useQuery: (fn: unknown) => results[getFunctionName(fn)],
  useMutation: () => send,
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

  it('asks an account without a name for one, the desk needs it (#474)', async () => {
    results['users.viewer'] = { _id: 'u1' };
    show(false);
    fireEvent.change(screen.getByLabelText(/Dein Preis/), { target: { value: '15' } });
    const button = screen.getByRole('button', { name: 'Vorschlag senden' });
    fireEvent.click(button);
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Dein Name'), { target: { value: ' Erika Muster ' } });
    fireEvent.click(button);
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 15, name: 'Erika Muster' })
      )
    );
  });

  it('leaves the name out for everybody else', () => {
    results['users.viewer'] = { _id: 'u1', firstName: 'Erika' };
    show(false);
    expect(screen.queryByLabelText('Dein Name')).toBeNull();
  });

  it('shows the code for the cash desk once the price is agreed', () => {
    show(false, { _id: 'o1', amount: 15, status: 'accepted', code: '4711' });
    expect(screen.getByText('4711')).toBeInTheDocument();
    expect(screen.getByText(/Zeig an der Kasse diesen Code/)).toBeInTheDocument();
  });

  it('says so instead when the seller accepted the offer of someone else', () => {
    show(true, { _id: 'o1', amount: 15, status: 'rejected' });
    expect(screen.getByText(/schon ein Preis mit jemand anderem vereinbart/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
