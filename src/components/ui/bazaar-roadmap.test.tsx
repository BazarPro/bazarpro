import { render, screen, within } from '@testing-library/react';
import { Megaphone, ShoppingCart, Users } from 'lucide-react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { BazaarRoadmap } from './bazaar-roadmap';
import type { NextStep } from './next-steps';

const roadmapOf = (steps: NextStep[]) => {
  render(
    <MemoryRouter>
      <BazaarRoadmap steps={steps} label="So läuft dein Basar" nowLabel="Jetzt dran" />
    </MemoryRouter>
  );
  return screen.getByRole('navigation', { name: 'So läuft dein Basar' });
};

describe('BazaarRoadmap', () => {
  it('links every stop to its page and marks the one due now', () => {
    const roadmap = roadmapOf([
      { id: 'promote', icon: Megaphone, title: 'Werbung machen', to: '/promo', done: true },
      { id: 'sellers', icon: Users, title: 'Verkäufer einladen', to: '/sellers', done: true },
      {
        id: 'sale',
        icon: ShoppingCart,
        title: 'An der Kasse verkaufen',
        short: 'Verkauf',
        text: '3 von 10 verkauft',
        to: '/checkout',
        current: true,
      },
    ]);
    const links = within(roadmap).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/promo',
      '/sellers',
      '/checkout',
    ]);
    // The name stays readable for screen readers on phones, where only the current one shows
    expect(within(roadmap).getByRole('link', { name: /Verkäufer einladen/ })).toBeVisible();
    const current = roadmap.querySelector('[aria-current="step"]');
    // One word fits below a stop
    expect(current).toHaveTextContent('Verkauf (Jetzt dran): 3 von 10 verkauft');
    expect(current).not.toHaveTextContent('An der Kasse');
  });

  it('shows a lapsed step neutral, a forgotten one with the dashed yellow edge', () => {
    const roadmap = roadmapOf([
      { id: 'promote', icon: Megaphone, title: 'Werbung machen', to: '/promo', lapsed: true },
      { id: 'sellers', icon: Users, title: 'Verkäufer', to: '/sellers' },
      { id: 'sale', icon: ShoppingCart, title: 'Verkaufen', to: '/checkout', current: true },
    ]);
    const circle = (name: RegExp) =>
      within(roadmap).getByRole('link', { name }).querySelector('span');
    expect(circle(/Werbung machen/)).not.toHaveClass('border-dashed');
    expect(circle(/Verkäufer/)).toHaveClass('border-dashed');
  });
});
