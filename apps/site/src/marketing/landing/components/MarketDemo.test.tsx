// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '@app/i18n';
import { MarketDemo } from './MarketDemo';

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock('../hooks/useLandingMotion', () => ({
  usePrefersReducedMotion: () => motion.reduced,
  useInView: () => ({ inView: true }),
}));

beforeEach(async () => {
  await i18n.changeLanguage('de');
  motion.reduced = false;
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function advance(steps: number) {
  for (let i = 0; i < steps; i++) act(() => vi.advanceTimersByTime(5500));
}

it('cycles through the examples, then loops the explicitly chosen kind', () => {
  render(<MarketDemo />);
  advance(6);
  expect(screen.getByRole('button', { name: 'Kleidung', pressed: true })).toBeInTheDocument();
  click('Ski');
  advance(3);
  expect(screen.getByText('Wann war der Service?')).toBeInTheDocument();
  act(() => vi.advanceTimersByTime(2800));
  expect(screen.getByText(/andere Interessenten/)).toBeInTheDocument();
  advance(3);
  expect(screen.getByRole('button', { name: 'Ski', pressed: true })).toBeInTheDocument();
  expect(screen.getByRole('heading')).toHaveTextContent('Basar anlegen');
});

it('waits for playback with reduced motion and pauses for manual navigation', () => {
  motion.reduced = true;
  render(<MarketDemo />);
  advance(2);
  expect(screen.getByRole('heading')).toHaveTextContent('Basar anlegen');
  click('Ablauf abspielen');
  advance(1);
  expect(screen.getByRole('heading')).toHaveTextContent('Artikel etikettieren');
  click(/Schritt 3/);
  advance(2);
  expect(screen.getByRole('heading')).toHaveTextContent('Ware annehmen');
});

it.each([
  ['Räder', /120 € annehmen/, '105 €'],
  ['Räder', /Bei 140/, '123 €'],
  ['Kleidung', /Auf 24/, '21,60 €'],
  ['Kleidung', /Bei 30/, '27 €'],
] as const)('calculates the payout for %s after %s', (kind, choice, total) => {
  render(<MarketDemo />);
  click(kind);
  click(/Schritt 4/);
  click(choice);
  click('Abrechnung ansehen');
  expect(screen.getByText(/Von .* bleiben/)).toHaveTextContent(total);
});

it('jumps to the selected example and lets a visitor reveal the answer', () => {
  render(<MarketDemo />);
  click('Ski');
  click(/Schritt 4/);
  click('Antwort anzeigen');
  expect(screen.getByText(/andere Interessenten/)).toBeInTheDocument();
  click('Verkaufen');
  expect(screen.getByRole('heading')).toHaveTextContent('An der Kasse scannen');
});
