import { describe, expect, it } from 'vitest';
import { parseCsv } from './csvImport';
import {
  buildSellerRows,
  guessSellerTargets,
  parseSellerNumber,
  repeatedNumbers,
  splitName,
  withoutNumbers,
} from './sellerImport';

describe('guessSellerTargets', () => {
  it.each([
    [
      ['Nr.', 'Vorname', 'Nachname', 'E-Mail', 'Telefon'],
      ['number', 'firstName', 'lastName', 'email', 'phone'],
    ],
    [
      ['Verkäufernummer', 'Name', 'Mailadresse', 'Handynummer', 'Hausnummer', 'PLZ'],
      ['number', 'name', 'email', 'phone', 'ignore', 'ignore'],
    ],
    [
      ['Name', 'Vorname', 'Email', 'Verkäufer-Nr'],
      ['lastName', 'firstName', 'email', 'number'],
    ],
    [
      ['No', 'First name', 'Last name', 'Email', 'Mobile phone'],
      ['ignore', 'firstName', 'lastName', 'email', 'phone'],
    ],
    [
      ['Verkäufer', 'E-Mail', 'E-Mail 2'],
      ['name', 'email', 'ignore'],
    ],
  ])('%s', (header, targets) => {
    expect(guessSellerTargets(header, false)).toEqual(targets);
  });

  it('leaves the numbers out without taking the column for a name', () => {
    const targets = guessSellerTargets(['Verkäufer-Nr.', 'Verkäufer', 'E-Mail'], false);
    expect(withoutNumbers(targets)).toEqual(['ignore', 'name', 'email']);
    // A number this app could not keep is no reason to refuse the person then
    const table = {
      header: ['Verkäufer-Nr.', 'Verkäufer', 'E-Mail'],
      rows: [['A-17', 'Anna Bauer', 'a@b.de']],
    };
    expect(buildSellerRows(table, targets)[0].problem?.code).toBe('numberInvalid');
    expect(buildSellerRows(table, withoutNumbers(targets))[0].person?.number).toBe(undefined);
    expect(buildSellerRows(table, withoutNumbers(targets))[0].person?.lastName).toBe('Bauer');
  });

  it('knows fee groups only where the bazaar has some', () => {
    expect(guessSellerTargets(['Gruppe'], true)).toEqual(['feeGroup']);
    expect(guessSellerTargets(['Gruppe'], false)).toEqual(['ignore']);
  });
});

it.each([
  ['Sabine Krause', 'Sabine', 'Krause'],
  ['Krause, Sabine', 'Sabine', 'Krause'],
  ['Anna  Maria Huber', 'Anna Maria', 'Huber'],
  ['Anna von Berg', 'Anna', 'von Berg'],
  ['Sabine', 'Sabine', ''],
])('splits the name %s', (text, firstName, lastName) => {
  expect(splitName(text)).toEqual({ firstName, lastName });
});

it.each([
  ['17', 17],
  ['Nr. 17', 17],
  ['017', 17],
  ['17,0', 17],
  ['0', undefined],
  ['A17', undefined],
  ['100000', undefined],
])('reads the number %s', (text, number) => {
  expect(parseSellerNumber(text)).toBe(number);
});

describe('buildSellerRows', () => {
  const rows = (text: string, groups?: { id: string; label: string }[]) => {
    const table = parseCsv(text);
    return buildSellerRows(table, guessSellerTargets(table.header, !!groups), groups);
  };

  it('takes people over with number, group and a clean address', () => {
    expect(
      rows('Nr;Name;Mail;Gruppe\n17;Sabine Krause; Sabine@Example.org ;mitglieder', [
        { id: 'g1', label: 'Mitglieder' },
      ])
    ).toEqual([
      {
        line: 2,
        person: {
          firstName: 'Sabine',
          lastName: 'Krause',
          email: 'sabine@example.org',
          phone: undefined,
          number: 17,
          feeGroupId: 'g1',
        },
      },
    ]);
  });

  it('says why a row is left out, and keeps people without an address', () => {
    const result = rows(
      [
        'Nr;Vorname;Nachname;E-Mail',
        '1;Anna;A;anna@example.org',
        '2;Anna;A;ANNA@example.org',
        '3;Bea;B;bea(at)example.org',
        'x;Cem;C;cem@example.org',
        '5;Dana;D;-',
        '6;Emil;;',
      ].join('\n')
    );
    expect(result.map((row) => row.problem?.code)).toEqual([
      undefined,
      'twice',
      'emailInvalid',
      'numberInvalid',
      undefined,
      'nobody',
    ]);
    expect(result[4].person?.email).toBeUndefined();
  });
});

it('counts numbers given twice', () => {
  expect(repeatedNumbers([{ number: 1 }, { number: 1 }, { number: 2 }, {}, {}])).toBe(1);
});
