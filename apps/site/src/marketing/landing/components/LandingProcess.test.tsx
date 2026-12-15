// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import i18n from '@app/i18n';
import { LandingProcess } from './LandingProcess';

it('wraps from the first step to pickup and back with a swipe', async () => {
  await i18n.changeLanguage('de');
  render(<LandingProcess />);
  fireEvent.click(screen.getByRole('button', { name: 'Vorheriger Schritt' }));
  const heading = screen.getByRole('heading', { name: 'Geld & Ware abholen' });
  expect(screen.getByText(/40,50/)).toBeInTheDocument();
  fireEvent.touchStart(heading, { touches: [{ clientX: 150, clientY: 20 }] });
  fireEvent.touchEnd(heading, { changedTouches: [{ clientX: 50, clientY: 20 }] });
  expect(screen.getByRole('heading', { name: 'Fotografieren & inserieren' })).toBeInTheDocument();
});
