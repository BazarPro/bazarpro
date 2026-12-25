import { describe, expect, it, vi } from 'vitest';
import { jsPDF } from 'jspdf';
import type { Id } from './api/types';
import { helveticaWidth } from './labelFontMetrics';
import { MM_PER_PT, planLabel } from './labelLayout';
import {
  buildLabelSheets,
  buildLabelsPdf,
  downloadLabelsPdf,
  labelInfoLine,
  labelPrice,
  wrapTitle,
} from './productQRCodePdf';

const save = vi.hoisted(() => vi.fn());
const written = vi.hoisted(() => [] as { t: string; x: number; y: number }[]);
// save() is set per document, so it is replaced in the constructor
vi.mock('jspdf', async (importOriginal) => {
  const original = await importOriginal<typeof import('jspdf')>();
  class TestPdf extends original.jsPDF {
    constructor(...args: ConstructorParameters<typeof original.jsPDF>) {
      super(...args);
      this.save = save;
      const text = this.text.bind(this);
      this.text = ((t: string, x: number, y: number, ...rest: never[]) => {
        written.push({ t: String(t), x, y });
        return text(t, x, y, ...rest);
      }) as typeof this.text;
    }
  }
  return { ...original, jsPDF: TestPdf };
});
const id = (n: number) => `product${n}` as Id<'products'>;

describe('labels', () => {
  it('info line with size and price', () => {
    const label = { productId: id(1), title: 'Body', sortCode: 17, size: '104', price: 5 };
    expect(labelInfoLine(label)).toBe('Gr. 104 · 5,00 €');
    expect(labelInfoLine({ productId: id(1), title: 'Rad' })).toBe('');
  });

  it('prices from 1000 € on go without cents', () => {
    expect(labelPrice(8.5)).toBe('8,50');
    expect(labelPrice(999.99)).toBe('999,99');
    expect(labelPrice(1200)).toBe('1200');
  });

  it('free items say so instead of a price of 0,00 (#494)', () => {
    expect(labelPrice(0)).toBe('gratis');
    expect(labelInfoLine({ title: 'Body', size: '104', price: 0 })).toBe('Gr. 104 · gratis');
  });

  it('small labels: size next to the price, above it when both do not fit', () => {
    const title = 'Winterjacke mit Kapuze, gefüttert, dunkelblau';
    const texts = (size: string, price: number) => {
      written.length = 0;
      buildLabelsPdf([{ productId: id(1), title, sortCode: 4821377, size, price }], 'small');
      return [...written];
    };
    const row = texts('104', 8.5);
    const [sizeRow, priceRow] = ['104', '8,50'].map((t) => row.find((c) => c.t === t)!);
    expect(sizeRow.y).toBe(priceRow.y);
    expect(sizeRow.x).toBeLessThan(priceRow.x);
    const titleLines = row.filter((c) => c.t.length > 3 && title.includes(c.t.replace('…', '')));
    expect(titleLines.map((c) => c.t)).toHaveLength(2);

    // Two digits before the comma: a little smaller, but still in one row (#494)
    for (const [size, price] of [
      ['116', 12.5],
      ['XXL', 45],
    ] as const) {
      const tight = texts(size, price);
      const [left, right] = [size, labelPrice(price)].map((t) => tight.find((c) => c.t === t)!);
      expect(left.y).toBe(right.y);
    }

    const stacked = texts('134/140', 999.99);
    const [sizeStack, priceStack] = ['134/140', '999,99'].map(
      (t) => stacked.find((c) => c.t === t)!
    );
    expect(sizeStack.y).toBeLessThan(priceStack.y);
  });

  it('prints the seller number instead of the sorting mark, on both sheets', () => {
    for (const format of ['small', 'standard'] as const) {
      for (const sellerNumber of [7, 99_999]) {
        const label = { productId: id(1), title: 'Winterjacke', sellerNumber, size: '104' };
        const plan = planLabel({ ...label, price: 8.5 }, format, (text, pt, bold) => {
          return helveticaWidth(text, bold) * pt * MM_PER_PT;
        });
        expect(plan.mark).toBeUndefined();
        const number = plan.texts.find(({ text }) => text === `Nr. ${sellerNumber}`)!;
        const width = helveticaWidth(number.text, true) * number.pt * MM_PER_PT;
        // Large enough to sort by, within the label and above the row with the size
        expect(number.pt).toBeGreaterThan(9);
        expect(width).toBeLessThan(format === 'small' ? 19 : 58);
        const below = plan.texts.filter(({ text }) => text.includes('104'));
        expect(below.length).toBe(1);
        expect(number.y).toBeLessThan(below[0].y);
        if (format === 'small') expect(number.x + width).toBeLessThan(plan.width - 1);
      }
    }
  });

  it('wraps long titles to the given lines and shortens the rest', () => {
    const doc = new jsPDF({ unit: 'mm' });
    doc.setFontSize(8);
    expect(wrapTitle(doc, 'Body', 40, 2)).toEqual(['Body']);
    const lines = wrapTitle(doc, 'Sehr schöne warme Winterjacke mit Kapuze und Fleece', 25, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith('…')).toBe(true);
    expect(wrapTitle(doc, 'Donaudampfschifffahrtsgesellschaft', 15, 2)[0].endsWith('…')).toBe(true);
  });

  it('fits 40 small or 12 large labels on a page', async () => {
    const labels = Array.from({ length: 41 }, (_, i) => ({
      productId: id(i),
      title: `Artikel ${i}`,
      sortCode: 3,
      size: '98',
    }));
    expect(buildLabelsPdf(labels, 'small').getNumberOfPages()).toBe(2);
    expect(buildLabelsPdf(labels.slice(0, 13), 'standard').getNumberOfPages()).toBe(2);
  });

  it('downloads what the backend returns', async () => {
    const query = vi.fn().mockResolvedValue({
      format: 'small',
      labels: [{ productId: id(1), title: 'Body', sortCode: 1 }],
    });
    const client = { query } as never;
    expect(await downloadLabelsPdf(client, [id(1)], 'event1' as Id<'events'>)).toBe(1);
    expect(query).toHaveBeenCalledWith(expect.anything(), {
      productIds: [id(1)],
      eventId: 'event1',
    });
    expect(save).toHaveBeenCalledWith('BazarPro-Etiketten.pdf');
    expect(await downloadLabelsPdf(client, [])).toBe(0);
  });

  it('asks the backend in batches, so a large bazaar fits', async () => {
    const query = vi.fn(async (_fn: unknown, args: { productIds: string[] }) => ({
      format: 'small',
      // One label per batch keeps the PDF of this test small
      labels: [{ productId: args.productIds[0], title: 'Teil' }],
    }));
    const ids = Array.from({ length: 1201 }, (_, i) => id(i));
    expect(await downloadLabelsPdf({ query } as never, ids, 'event1' as Id<'events'>)).toBe(3);
    expect(query.mock.calls.map(([, args]) => args.productIds.length)).toEqual([500, 500, 201]);
  });

  it('puts items of bazaars with different sheets on separate pages', async () => {
    const label = (n: number, format: 'small' | 'standard') => ({
      productId: id(n),
      title: `Teil ${n}`,
      format,
    });
    // 40 small ones from place 2 need two pages, the large one its own
    const small = Array.from({ length: 40 }, (_, i) => label(i, 'small'));
    const sheets = buildLabelSheets([
      { format: 'small', labels: small, startAt: 2 },
      { format: 'standard', labels: [label(99, 'standard')] },
    ]);
    expect(sheets.getNumberOfPages()).toBe(3);

    const query = vi.fn().mockResolvedValue({
      format: 'standard',
      labels: [label(1, 'small'), label(2, 'standard'), label(3, 'small')],
    });
    const ids = [id(1), id(2), id(3)];
    const start = { small: 2, standard: 5 };
    expect(await downloadLabelsPdf({ query } as never, ids, undefined, start)).toBe(3);
  });

  it('compresses the labels of a whole bazaar', () => {
    const labels = Array.from({ length: 80 }, (_, i) => ({
      productId: id(i),
      title: `Teil ${i}`,
      sortCode: 66_647,
    }));
    const size = (compress: boolean) =>
      buildLabelsPdf(labels, 'small', 1, compress).output('arraybuffer').byteLength;
    expect(size(true)).toBeLessThan(size(false) / 2);
  });

  const label = (n: number) => ({ productId: id(n), title: `Teil ${n}`, sortCode: 88_875 });
  const pages = (doc: ReturnType<typeof buildLabelsPdf>) => doc.getNumberOfPages();

  it('starts on a free place and goes on with a new sheet', () => {
    const labels = Array.from({ length: 3 }, (_, i) => label(i));
    expect(pages(buildLabelsPdf(labels, 'small', 38))).toBe(1);
    expect(pages(buildLabelsPdf(labels, 'small', 39))).toBe(2);
    expect(pages(buildLabelsPdf(labels, 'small', 40))).toBe(2);
    expect(pages(buildLabelsPdf(labels, 'small', 999))).toBe(2);
    expect(pages(buildLabelsPdf(labels, 'small', -3))).toBe(1);
  });

  it('says where to cut in both formats', () => {
    for (const format of ['small', 'standard'] as const) {
      const doc = buildLabelsPdf([label(1), label(2)], format, 1, false);
      expect(doc.output()).toContain('Entlang der grauen Linien ausschneiden');
    }
  });

  it('draws the sorting mark in both formats', () => {
    for (const format of ['small', 'standard'] as const) {
      const pdf = buildLabelsPdf([label(1)], format, 1, false).output();
      // Code 88875: 5 U · AE · 67
      for (const part of ['5', 'U', 'AE', '67']) expect(pdf).toContain(`(${part}) Tj`);
    }
  });
});
