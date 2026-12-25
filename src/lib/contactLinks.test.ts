import { describe, expect, it } from 'vitest';
import { contactParts } from './contactLinks';

const links = (text: string) =>
  contactParts(text).flatMap(({ text, href }) => (href ? [[text, href]] : []));

describe('contactParts', () => {
  it('finds mail addresses, numbers and links, and keeps every character', () => {
    const text =
      'Erika Muster\nTel. 0731 / 12 34 56 oder +49 (0)170 1234567\nbasar@example.org, www.example.org/basar.';
    expect(
      contactParts(text)
        .map((part) => part.text)
        .join('')
    ).toBe(text);
    expect(links(text)).toEqual([
      ['0731 / 12 34 56', 'tel:0731123456'],
      ['+49 (0)170 1234567', 'tel:+491701234567'],
      ['basar@example.org', 'mailto:basar@example.org'],
      ['www.example.org/basar', 'https://www.example.org/basar'],
    ]);
  });

  it('takes two numbers apart', () => {
    expect(links('0731 123456 / 0170 1234567')).toEqual([
      ['0731 123456', 'tel:0731123456'],
      ['0170 1234567', 'tel:01701234567'],
    ]);
  });

  it.each([
    '01067 Dresden',
    '05.12.2026',
    '08:00-12:00 Uhr',
    '09-12 Uhr',
    'javascript:alert(1)',
    'Konto DE02 1203 0000 0000 2020 51',
  ])('leaves %s as text', (text) => expect(links(text)).toEqual([]));

  it('only links to the web, mail and phone', () => {
    expect(links('javascript://www.example.org')).toEqual([
      ['www.example.org', 'https://www.example.org'],
    ]);
  });
});
