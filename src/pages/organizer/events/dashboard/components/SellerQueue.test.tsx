import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import '../../../../../i18n';
import type { VendorWithCalculations } from '../../../../../lib/api/types';
import { SellerQueue } from './SellerQueue';

const row = (number: number, name = `Person ${number}`) => ({
  vendor: { _id: `u${number}`, name, sellerNumber: number } as VendorWithCalculations,
  text: '3 Artikel angemeldet',
});
const show = (onCreate = vi.fn()) => {
  render(
    <MemoryRouter>
      <SellerQueue
        eventId="e1"
        view="intake"
        open={[1, 2, 3, 4, 5, 6, 7].map((number) => row(number))}
        done={[row(8, 'Eva Klein')]}
        openTitle="Offen"
        doneTitle="Fertig"
        openEmpty="Alle haben abgegeben."
        onCreate={onCreate}
      />
    </MemoryRouter>
  );
  return onCreate;
};
const search = (value: string) =>
  fireEvent.change(screen.getByLabelText('Name oder Nummer'), { target: { value } });

describe('the sellers at a desk', () => {
  it('shows the first five of each list, all on request', () => {
    show();
    const open = within(screen.getByRole('region', { name: /Offen/ }));
    expect(open.getAllByRole('link')).toHaveLength(5);
    fireEvent.click(open.getByRole('button', { name: 'Alle 7 zeigen' }));
    expect(open.getAllByRole('link')).toHaveLength(7);
    expect(screen.getByRole('link', { name: /Eva Klein/ })).toHaveAttribute(
      'href',
      '/events/view/e1/intake/u8'
    );
  });

  it('finds by number and name in both lists', () => {
    show();
    search('8');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    search('eva');
    expect(screen.getByRole('link', { name: /Eva Klein/ })).toBeInTheDocument();
  });

  it('offers to write down who is not there yet, but no unknown number', () => {
    const onCreate = show();
    search('99');
    expect(screen.getByText('Niemand mit „99“ gefunden.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /99/ })).toBeNull();
    search('Mara Neu');
    fireEvent.click(screen.getByRole('button', { name: /Mara Neu/ }));
    expect(onCreate).toHaveBeenCalledWith('Mara Neu');
  });
});
