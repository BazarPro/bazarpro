import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import '../../../../i18n';
import type { VendorWithCalculations } from '../../../../lib/api/types';
import { SettlePage } from './SettlePage';

const HOUR = 3_600_000;
const NOW = Date.now();
const vendor = (number: number, name: string, itemsLeft: number) =>
  ({
    _id: `u${number}`,
    name,
    sellerNumber: number,
    itemsLeft,
    payout: 20,
    settlement: 'due',
  }) as VendorWithCalculations;
const inventory = {
  access: { isLoading: false, canManage: true, can: () => true },
  event: { _id: 'e1', startDate: NOW - HOUR, endDate: NOW + HOUR },
  vendors: [vendor(4, 'Ben Fischer', 0), vendor(5, 'Clara Wagner', 3)],
  now: NOW,
};
vi.mock('./components/useInventory', () => ({ useInventory: () => inventory }));
vi.mock('../../../../lib/pendingChanges', () => ({
  pendingChangesPath: () => '/',
  usePendingChanges: () => ({ sales: [] }),
}));
vi.mock('../../../../components/scanner/LazyTeamScanner', () => ({ TeamScanner: () => null }));

const show = (endDate: number) => {
  inventory.event.endDate = endDate;
  render(
    <MemoryRouter initialEntries={['/events/view/e1/settle']}>
      <Routes>
        <Route path="/events/view/:eventId/settle" element={<SettlePage />} />
      </Routes>
    </MemoryRouter>
  );
};

describe('the desk for settling', () => {
  it('says while the sale runs what is still unsold', () => {
    show(NOW + HOUR);
    expect(screen.getByRole('link', { name: /Clara Wagner/ })).toHaveTextContent(
      '3 Artikel noch unverkauft'
    );
    expect(screen.getByRole('link', { name: /Ben Fischer/ })).toHaveTextContent(
      'Alles verkauft oder schon zurück'
    );
  });

  it('says afterwards what has to be given back', () => {
    show(NOW - HOUR / 2);
    expect(screen.getByRole('link', { name: /Clara Wagner/ })).toHaveTextContent(
      '3 Artikel zurückgeben'
    );
    expect(screen.queryByText(/unverkauft/)).toBeNull();
  });
});
