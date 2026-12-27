import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { VendorWithCalculations } from '../../../lib/api/types';
import type { HelperPermission } from '../../../shared/constants';
import { ParticipationSection, SellerSteps } from './SellerSections';
import type { SellerStep } from './sellerSteps';

const vendor = { _id: 'v', name: 'Anna', commissionPercent: 10, sells: true, sellerNumber: 7 };
const steps: SellerStep[] = [{ kind: 'accept', count: 8, needs: 'intake' }];

const show = (rights: HelperPermission[], due = steps) =>
  render(
    <MemoryRouter>
      <SellerSteps
        steps={due}
        shifts={[]}
        vendor={vendor as unknown as VendorWithCalculations}
        can={(right) => rights.includes(right)}
        paths={{ intake: '/items', settlement: '/settle', plan: '/plan' }}
      />
    </MemoryRouter>
  );

describe('SellerSteps', () => {
  it('leads to a step for who may take it', () => {
    show(['intake']);
    expect(screen.getByRole('link', { name: '8 Artikel annehmen' })).toHaveAttribute(
      'href',
      '/items'
    );
  });
  it('shows helpers no step they may not take (#481)', () => {
    show(['sale']);
    expect(screen.queryByText('8 Artikel annehmen')).toBeNull();
    expect(screen.getByText('Für dich ist gerade nichts zu tun')).toBeInTheDocument();
  });
  it('gives back where the money is paid, and marks what the bank does', () => {
    show(
      ['payout'],
      [
        { kind: 'return', count: 2, needs: 'return' },
        { kind: 'onTheWay', amount: 12.5, needs: 'payout' },
      ]
    );
    expect(
      screen.getByRole('link', { name: 'Überweisung über 12,50 € ist unterwegs' })
    ).toHaveAttribute('href', '/settle');
  });
  it('says when nothing is open at all', () => {
    show(['sale'], []);
    expect(screen.getByText('Gerade ist nichts zu tun')).toBeInTheDocument();
  });
});

it('shows no fee group for who only helps (#471)', () => {
  const helper = { _id: 'h', name: 'Hanna', isHelper: true, sells: false, commissionPercent: 10 };
  render(
    <ParticipationSection vendor={helper as unknown as VendorWithCalculations} isOwner={false} />
  );
  expect(screen.getByText('Hilft mit, verkauft nicht')).toBeInTheDocument();
  expect(screen.queryByText('Gebührengruppe')).toBeNull();
});
