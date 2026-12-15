// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import i18n from '@app/i18n';
import { CardPaymentScene } from './CardPaymentScene';

beforeEach(async () => {
  await i18n.changeLanguage('de');
  render(<CardPaymentScene />);
});

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
}

it('steps through the reader by tapping the device, the arrows and the numbered steps', () => {
  click('Demo: Mit Karte kassieren');
  expect(screen.getByText('SumUp · Bereit zur Zahlung')).toBeInTheDocument();
  click('Nächster Schritt');
  expect(screen.getByText('Mit Karte bezahlt')).toBeInTheDocument();
  click('Vorheriger Schritt');
  expect(screen.getByText('Karte auflegen')).toBeInTheDocument();
  click(/Schritt 1:/);
  expect(screen.getByText('Summe (3 Artikel)')).toBeInTheDocument();
});

it('skips the card reader for cash and resets when changing methods', () => {
  click('Mit Karte kassieren');
  fireEvent.click(screen.getByRole('radio', { name: 'Bar' }));
  expect(screen.queryByText('SumUp Solo')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Verkauf abschließen' })).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox'));
  click('Verkauf abschließen');
  expect(screen.getByText('Bar bezahlt')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: 'Karte' }));
  expect(screen.getByText('Mit Karte kassieren')).toBeInTheDocument();
});
