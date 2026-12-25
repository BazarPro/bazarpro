import { describe, expect, it } from 'vitest';
import { hasContactDetails } from './contactDetails';

describe('hasContactDetails', () => {
  it.each([
    'Ruf mich an: 0731 123456',
    'Meine Nummer ist +49 (0)151-234 56 78',
    '0151/2345678',
    'Schreib an anna@example.org',
    'Mehr unter https://example.org/ski',
    'Schau auf www.beispiel.test',
    'Bei kleinanzeigen.de ist er billiger',
  ])('finds them in "%s"', (text) => {
    expect(hasContactDetails(text)).toBe(true);
  });

  it.each([
    'Wie lang sind die Ski?',
    'Gekauft am 03.04.2021 oder 01.02.?',
    'Passt er ab 0 bis 12 Monate, Größe 50/56/62?',
    'Sind es 100,00 € für 2 Stück?',
    'Artikelnummer 4006381333931?',
    'Ist er noch da.Danke',
  ])('leaves "%s" alone', (text) => {
    expect(hasContactDetails(text)).toBe(false);
  });
});
