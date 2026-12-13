import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import i18n from '../../../../../i18n';
import { CardPaymentScene } from './CardPaymentScene';

beforeEach(async () => {
  await i18n.changeLanguage('de');
  render(<CardPaymentScene />);
});

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
}

it('steps through the reader by tapping the device, the arrows and the numbered steps', () => {
  click('Demo: An Kartenleser senden');
  expect(screen.getByText('SumUp · Bereit zur Zahlung')).toBeInTheDocument();
  click('Nächster Schritt');
  expect(screen.getByText('Mit Karte bezahlt')).toBeInTheDocument();
  click('Vorheriger Schritt');
  expect(screen.getByText('Karte auflegen')).toBeInTheDocument();
  click(/Schritt 1:/);
  expect(screen.getByText('3 Artikel im Warenkorb')).toBeInTheDocument();
});

it('skips the card reader for cash and resets when changing methods', () => {
  click('An Kartenleser senden');
  click('Bar');
  expect(screen.queryByText('SumUp Solo')).not.toBeInTheDocument();
  click('Bargeld annehmen');
  expect(screen.getByText('Bar bezahlt')).toBeInTheDocument();
  click('Karte');
  expect(screen.getByText('An Kartenleser senden')).toBeInTheDocument();
});
