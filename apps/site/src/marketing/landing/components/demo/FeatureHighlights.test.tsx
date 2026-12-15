// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import i18n from '@app/i18n';
import { FeatureHighlights } from './FeatureHighlights';

beforeEach(async () => {
  await i18n.changeLanguage('de');
  render(<FeatureHighlights />);
});

function choose(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
}

it('calculates the checkout price and lets sellers accept or decline an offer', () => {
  fireEvent.change(screen.getByRole('slider'), { target: { value: '50' } });
  expect(screen.getByRole('status')).toHaveTextContent('10,00 €');
  choose('Verhandeln');
  choose('Annehmen');
  expect(screen.getByText('15,00 €')).toBeInTheDocument();
  choose('Ablehnen');
  expect(screen.getByText('20,00 €')).toBeInTheDocument();
});

it('keeps the total when the simulated register reconnects and can start over', () => {
  choose('Offline-Kasse');
  for (let i = 0; i < 3; i++) choose(/verkaufen/);
  choose('WLAN einschalten');
  expect(screen.getByText('Alles nachgebucht')).toBeInTheDocument();
  expect(screen.getByText('71,50 €')).toBeInTheDocument();
  choose('Neu starten');
  expect(screen.getByText('0,00 €')).toBeInTheDocument();
});

it('links the chosen template to its guide', () => {
  choose('Vorlagen');
  choose(/Fahrradbörse/);
  expect(screen.getByRole('link')).toHaveAttribute('href', '/fahrradboerse');
});

it('switches labels and walks through a card payment', () => {
  choose('Universal-Etiketten');
  expect(screen.getByRole('img', { name: /Jacke/ })).toBeInTheDocument();
  choose('Nächster Artikel');
  expect(screen.getByRole('img', { name: /Teddybär/ })).toBeInTheDocument();
  choose('Nächste Funktion');
  choose('Mit Karte kassieren');
  choose('Karte auflegen');
  expect(screen.getByText('Mit Karte bezahlt')).toBeInTheDocument();
  choose('Neu starten');
  expect(screen.getByText('Mit Karte kassieren')).toBeInTheDocument();
});

it('leaves the slider and vertical scrolling alone when swiping between demos', () => {
  const swipe = (target: HTMLElement, x: number, y: number) => {
    fireEvent.touchStart(target, { touches: [{ clientX: 120, clientY: 100 }] });
    fireEvent.touchEnd(target, { changedTouches: [{ clientX: x, clientY: y }] });
  };
  swipe(screen.getByRole('slider'), 20, 100);
  swipe(screen.getByRole('heading'), 55, 220);
  expect(screen.getByRole('slider')).toBeInTheDocument();
  swipe(screen.getByRole('heading'), 20, 105);
  expect(screen.getByText('Annehmen')).toBeInTheDocument();
});
