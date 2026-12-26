import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FunctionReturnType } from '../../../../lib/api/types';
import type { api } from '../../../../lib/api/functions';
import { OfferDecision } from './OfferDecision';

const respond = vi.hoisted(() => vi.fn());
vi.mock('../../../../lib/api/react', () => ({ useMutation: () => respond }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

type OfferView = FunctionReturnType<typeof api.offers.getOffersForProduct>[number];
const offer = { _id: 'o1', amount: 30, status: 'pending', buyerName: 'Kim' } as OfferView;
const show = (price = 40) =>
  render(<OfferDecision offer={offer} price={price} hasOthers={false} />);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('deciding about a price offer (#494)', () => {
  beforeEach(() => respond.mockReset().mockResolvedValue(null));

  it('asks before accepting, a slip changes nothing', async () => {
    show();
    press('Annehmen');
    expect(screen.getByText('Vorschlag über 30,00 € annehmen?')).toBeVisible();
    press('Abbrechen');
    expect(respond).not.toHaveBeenCalled();
    press('Annehmen');
    press('Annehmen');
    await waitFor(() => expect(respond).toHaveBeenCalledWith({ offerId: 'o1', accept: true }));
  });

  it('asks before declining', async () => {
    show();
    press('Ablehnen');
    expect(respond).not.toHaveBeenCalled();
    press('Ablehnen');
    await waitFor(() => expect(respond).toHaveBeenCalledWith({ offerId: 'o1', accept: false }));
  });

  it('accepts at another price between the offer and the current one', async () => {
    show();
    press('Anderer Preis');
    const input = screen.getByLabelText('Dein Preis (€)');
    const confirm = screen.getByRole('button', { name: 'Zu diesem Preis annehmen' });
    for (const wrong of ['30', '40', '55']) {
      fireEvent.change(input, { target: { value: wrong } });
      expect(confirm).toBeDisabled();
    }
    fireEvent.change(input, { target: { value: '35,50' } });
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(respond).toHaveBeenCalledWith({ offerId: 'o1', accept: true, amount: 35.5 })
    );
  });

  it('offers no other price where there is none in between', () => {
    show(30);
    expect(screen.queryByRole('button', { name: 'Anderer Preis' })).toBeNull();
  });
});
