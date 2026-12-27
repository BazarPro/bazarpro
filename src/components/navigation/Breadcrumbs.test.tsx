import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { Breadcrumbs } from './Breadcrumbs';

it('leads back every step of the way; the page itself is no link', () => {
  render(
    <MemoryRouter>
      <Breadcrumbs
        trail={[
          { label: 'Abrechnung', to: '/cash' },
          { label: 'Einkäufe & Belege', to: '/receipts?q=rad' },
        ]}
        current="Beleg 7F3A"
      />
    </MemoryRouter>
  );
  const way = within(screen.getByRole('navigation', { name: 'Du bist hier' }));
  expect(way.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
    '/cash',
    '/receipts?q=rad',
  ]);
  expect(way.getByText('Beleg 7F3A')).toHaveAttribute('aria-current', 'page');
});
