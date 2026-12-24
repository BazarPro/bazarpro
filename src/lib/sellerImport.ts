/**
 * Import of a list of sellers from another program or a spreadsheet: guess what each column
 * means, turn the rows into people to invite. Pure functions, like csvImport.ts.
 */
import { lineOf, type CsvTable } from './csvImport';

export const SELLER_TARGETS = [
  'number',
  'firstName',
  'lastName',
  'name',
  'email',
  'phone',
  'feeGroup',
  'ignore',
] as const;
export type SellerTarget = (typeof SELLER_TARGETS)[number];

/** As in backend/src/modules/invitation_lists.rs */
export const MAX_LISTED_SELLERS = 1000;
const MAX_NUMBER = 99_999;
const MAX_NAME = 50;

const GUESSES: [RegExp, SellerTarget][] = [
  [/e-?mail|^mail/i, 'email'],
  [/^(vorname|first ?name|given ?name|rufname)/i, 'firstName'],
  [/^(nachname|familienname|zuname|last ?name|surname|family ?name)/i, 'lastName'],
  // "Verkäufernummer", "Nr.", "Kundennr"; not the phone, the house or the postal code
  [
    /^(?!.*(tel|mobil|handy|haus|iban|konto|plz|post|artikel)).*(nummer|number|\bnr\b\.?|nr\.?$|^#$)/i,
    'number',
  ],
  [/telefon|^tel\b|mobil|handy|phone/i, 'phone'],
  [/gruppe|group|status|mitglied/i, 'feeGroup'],
  // "Name", "Verkäufer", "Name, Vorname"
  [/^(name|verk(ä|ae)ufer(in)?|seller|teilnehmer|anbieter|kunde)\b/i, 'name'],
];

/**
 * Each meaning goes to one column at most; what is left is not taken over. A column of numbers
 * is recognized in any case; `withoutNumbers` leaves it out.
 */
export function guessSellerTargets(header: string[], feeGroups: boolean): SellerTarget[] {
  const taken = new Set<SellerTarget>();
  const targets = header.map((name): SellerTarget => {
    const guess = GUESSES.find(
      ([pattern, target]) =>
        !taken.has(target) && (target !== 'feeGroup' || feeGroups) && pattern.test(name.trim())
    );
    if (!guess) return 'ignore';
    taken.add(guess[1]);
    return guess[1];
  });
  // "Name" next to "Vorname" is the last name
  if (taken.has('firstName') && !taken.has('lastName') && taken.has('name')) {
    return targets.map((target) => (target === 'name' ? 'lastName' : target));
  }
  return targets;
}

/** Where labels do not show the seller number, nobody needs the old ones. */
export const withoutNumbers = (targets: SellerTarget[]): SellerTarget[] =>
  targets.map((target) => (target === 'number' ? 'ignore' : target));

/** "Krause, Sabine" or "Sabine Krause"; of several words the last is the family name. */
export function splitName(value: string): { firstName: string; lastName: string } {
  const text = value.replace(/\s+/g, ' ').trim();
  const comma = text.indexOf(',');
  if (comma >= 0) {
    return { firstName: text.slice(comma + 1).trim(), lastName: text.slice(0, comma).trim() };
  }
  // "Anna von Berg": the family name starts with its small words
  const small = text.search(/\s(von|van|de|del|der|den|zu|zum|zur|di|da|el|al)\s/);
  const cut = small > 0 ? small : text.lastIndexOf(' ');
  return cut < 0
    ? { firstName: text, lastName: '' }
    : { firstName: text.slice(0, cut), lastName: text.slice(cut + 1) };
}

/** "17", "Nr. 17", "017"; undefined if it is no seller number. */
export function parseSellerNumber(value: string): number | undefined {
  const digits = value.trim().match(/^(?:nr\.?|no\.?|#)?\s*(\d{1,9})(?:[.,]0+)?$/i)?.[1];
  const number = Number(digits);
  return digits && number >= 1 && number <= MAX_NUMBER ? number : undefined;
}

/** As the server checks it (EMAIL_PATTERN in backend/src/modules/instance.rs) */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ImportPerson {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  number?: number;
  feeGroupId?: string;
}

export type SellerProblem =
  | { code: 'emailInvalid'; value: string }
  | { code: 'numberInvalid'; value: string }
  | { code: 'twice'; value: string }
  | { code: 'nameTooLong'; max: number }
  | { code: 'nobody' };

export type SellerRow =
  | { line: number; person: ImportPerson; problem?: undefined }
  | { line: number; person?: undefined; problem: SellerProblem };

/** Empty cells as other programs write them */
const isBlank = (value: string) => /^[-–—/]*$|^(n\/a|null|keine?)$/i.test(value);

/**
 * Turns the rows into people. A row nobody could be invited from carries the reason; one
 * without an address is no problem yet: the organizer decides about those together.
 */
export function buildSellerRows(
  table: CsvTable,
  targets: SellerTarget[],
  feeGroups: { id: string; label: string }[] = []
): SellerRow[] {
  const groups = new Map(feeGroups.map((group) => [group.label.trim().toLowerCase(), group.id]));
  const emails = new Set<string>();
  return table.rows.map((row, index): SellerRow => {
    const line = lineOf(table, index);
    const fail = (problem: SellerProblem): SellerRow => ({ line, problem });
    const cell = (target: SellerTarget) => {
      const column = targets.indexOf(target);
      const value = column >= 0 ? (row[column] ?? '').trim() : '';
      return isBlank(value) ? '' : value;
    };
    const split = splitName(cell('name'));
    const firstName = cell('firstName') || split.firstName;
    const lastName = cell('lastName') || split.lastName;
    if (Math.max(firstName.length, lastName.length) > MAX_NAME) {
      return fail({ code: 'nameTooLong', max: MAX_NAME });
    }
    const email = cell('email')
      .replace(/^mailto:/i, '')
      .toLowerCase();
    if (email && !EMAIL.test(email)) return fail({ code: 'emailInvalid', value: email });
    if (!email && !(firstName && lastName)) return fail({ code: 'nobody' });
    if (email && emails.has(email)) return fail({ code: 'twice', value: email });
    const numberText = cell('number');
    const number = parseSellerNumber(numberText);
    if (numberText && number === undefined) {
      return fail({ code: 'numberInvalid', value: numberText });
    }
    if (email) emails.add(email);
    const person: ImportPerson = {
      firstName: firstName || undefined,
      lastName: lastName || undefined,
      email: email || undefined,
      phone: cell('phone') || undefined,
      number,
      feeGroupId: groups.get(cell('feeGroup').toLowerCase()),
    };
    return { line, person };
  });
}

/** Rows whose number another row before them has already: they get a new one. */
export function repeatedNumbers(people: ImportPerson[]): number {
  const seen = new Set<number>();
  return people.filter(({ number }) => {
    if (number === undefined) return false;
    if (seen.has(number)) return true;
    seen.add(number);
    return false;
  }).length;
}
