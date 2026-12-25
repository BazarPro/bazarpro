import { describe, expect, it } from 'vitest';
import type { Id, Payout } from './api/types';
import { labelPages, signaturePages, type PrintPage } from './payoutPrints';
import { buildPayoutPdf } from './payoutPrintsPdf';
import { openCashPayouts, openTransfers, paidPayouts, undecidedPayouts } from './payouts';

const payout = (sellerNumber: number | undefined, rest: Partial<Payout> = {}): Payout => ({
  sellerId: `u${sellerNumber}` as Id<'users'>,
  sellerNumber,
  name: `Person ${sellerNumber}`,
  amount: 10.1,
  group: 'cash',
  paidByTransfer: false,
  inFile: false,
  ...rest,
});
const overview = (payouts: Payout[]) => ({
  title: 'Kinderbasar',
  asOf: new Date(2026, 11, 25, 14, 30).getTime(),
  payouts,
});
const mixed = overview([
  payout(1),
  payout(2, { group: 'transfer', inFile: true, amount: 5 }),
  payout(3, { group: 'paid' }),
  payout(4, { group: 'missing' }),
  payout(5, { group: 'transfer', amount: 7.35 }),
  payout(6, { group: 'invalid' }),
  payout(7, { amount: 0.2 }),
]);
const texts = (pages: PrintPage[]) => pages.flatMap((page) => page.texts.map((t) => t.text));

describe('selections', () => {
  it('puts every payout in exactly one, with sums in cents', () => {
    expect(openCashPayouts(mixed)).toMatchObject({ count: 2, total: 10.3 });
    expect(openTransfers(mixed, false)).toMatchObject({ count: 1, total: 7.35 });
    expect(openTransfers(mixed, true)).toMatchObject({ count: 2, total: 12.35 });
    expect(undecidedPayouts(mixed).payouts.map((p) => p.sellerNumber)).toEqual([4, 6]);
    expect(paidPayouts(mixed).count).toBe(1);
  });
});

describe('envelope labels and signature list', () => {
  it('have the same open cash payouts in the same order', () => {
    const numbers = (pages: PrintPage[]) =>
      texts(pages)
        .map((text) => text.match(/^(?:Nr\. )?(\d+)$/)?.[1])
        .filter(Boolean);
    const labels = labelPages(mixed, { name: true, amount: true });
    expect(numbers(labels)).toEqual(['1', '7']);
    expect(numbers(signaturePages(mixed))).toEqual(['1', '7']);
  });

  it('prints name and amount on labels only when chosen', () => {
    const data = overview([payout(1)]);
    expect(texts(labelPages(data, { name: false, amount: false }))).toEqual(['Nr. 1']);
    expect(texts(labelPages(data, { name: true, amount: true }))).toEqual([
      'Nr. 1',
      'Person 1',
      '10,10 €',
    ]);
  });

  it('names a seller without a number on the label, never on the list', () => {
    const data = overview([payout(undefined, { name: 'Łukasz Žak' })]);
    expect(texts(labelPages(data, { name: false, amount: false }))).toEqual(['Lukasz Zak']);
    expect(texts(signaturePages(data)).join()).not.toContain('Zak');
  });

  it('keeps names and the sum off the list, and says as of when it is', () => {
    const list = texts(signaturePages(mixed)).join('|');
    expect(list).not.toContain('Person');
    expect(list).not.toContain('10,30');
    expect(list).toContain('2 Auszahlungen · Stand: 25.12.2026, 14:30');
  });

  it('goes on on the next page and stays on the paper', () => {
    const many = overview(
      Array.from({ length: 60 }, (_, i) =>
        payout(1000 + i, { name: 'Maximiliane von und zu Hohenstein-Wittgensteinsdorf' })
      )
    );
    const labels = labelPages(many, { name: true, amount: true });
    const list = signaturePages(many);
    expect(labels).toHaveLength(3);
    expect(texts(list)).toContain(`Seite ${list.length} von ${list.length}`);
    const pdf = buildPayoutPdf([...labels, ...list], false);
    expect(pdf.getNumberOfPages()).toBe(labels.length + list.length);
    for (const page of [...labels, ...list])
      for (const text of page.texts) {
        pdf.setFont('helvetica', text.bold ? 'bold' : 'normal').setFontSize(text.pt);
        const width = pdf.getTextWidth(text.text);
        const left = text.x - { left: 0, center: width / 2, right: width }[text.align ?? 'left'];
        expect(left).toBeGreaterThan(5);
        expect(left + width).toBeLessThan(205);
        expect(text.y).toBeLessThan(290);
        // Within its label, clear of the cut lines
        if (text.align === 'center') expect(width).toBeLessThan(57);
      }
  });

  it('is empty without open cash payouts', () => {
    const none = overview([payout(3, { group: 'paid' })]);
    expect(labelPages(none, { name: true, amount: true })).toEqual([]);
    expect(signaturePages(none)).toEqual([]);
  });
});
