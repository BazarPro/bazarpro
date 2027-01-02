import { jsPDF } from 'jspdf';
import { describe, expect, it } from 'vitest';
import type { Doc, Id, PayoutOverview } from './api/types';
import { donationListFile } from './donationListPdf';
import { packingListFile } from './packingListPdf';
import { printPages } from './payoutPrints';
import { buildPayoutPdf } from './payoutPrintsPdf';
import { previewPage, type PreviewPage } from './pdfPreview';
import { buildLabelSheets } from './productQRCodePdf';
import { sellerListFile } from './sellerListPdf';
import { sellerPrintoutFile } from './sellerPrintout';
import { setupPlanFile } from './setupPlanPdf';
import { basketLabelFile, sortSheetsFile } from './sortSheetsPdf';
import { volunteerPlanFile } from './volunteerPlanPdf';

const START = Date.UTC(2027, 2, 13, 8);
const event = {
  _id: 'e1' as Id<'events'>,
  title: 'Kinderbasar (Frühjahr)',
  location: 'Ulm',
  organizerId: 'u1' as Id<'users'>,
  startDate: START,
  endDate: START + 4 * 3_600_000,
  commission: 10,
  features: { donationPurpose: 'Kleiderkammer' },
};
const payouts: Pick<PayoutOverview, 'title' | 'asOf' | 'payouts'> = {
  title: event.title,
  asOf: START,
  payouts: [
    {
      sellerId: 'u2' as Id<'users'>,
      sellerNumber: 7,
      name: 'Łukasz Müller',
      amount: 38.85,
      group: 'cash',
      paidByTransfer: false,
      inFile: false,
    },
  ],
};
const label = {
  productId: '0199f2a4-7c1e-7b3a-9d2e-5f6a7b8c9d0e' as Id<'products'>,
  title: 'Winterjacke (blau) „Größe“',
  sortCode: 88_875,
  size: '104',
  price: 8.5,
  donation: true,
};
const seller = { sortCode: 66_647, name: 'Anna Rad', sellerNumber: 7 };
const shift = (title: string, supplies = false) => ({
  id: title,
  title,
  starts: START,
  ends: START + 3_600_000,
  capacity: 3,
  supplies,
  instructions: '',
  variants: {},
  permissions: [],
  sellers: true,
  external: false,
  taken: 0,
  counts: {},
});

/** Everything that has a preview in the app */
const PRINTS: Record<string, () => jsPDF> = {
  'large labels': () => buildLabelSheets([{ format: 'standard', labels: [label] }]),
  'small labels': () =>
    buildLabelSheets([
      { format: 'small', labels: [label, { ...label, sortCode: undefined, sellerNumber: 7 }] },
    ]),
  envelopes: () => buildPayoutPdf(printPages('labels', payouts, { name: true, amount: true })),
  signatures: () => buildPayoutPdf(printPages('list', payouts, { name: true, amount: true })),
  money: () => buildPayoutPdf(printPages('money', payouts, { name: true, amount: true })),
  sellers: () => sellerListFile(event, [seller]).doc,
  'sorting sheets': () => sortSheetsFile([seller], 'Achtung').doc,
  'basket label': () => basketLabelFile(seller).doc,
  'setup plan': () =>
    setupPlanFile({
      title: event.title,
      mode: 'registered',
      at: new Date(START),
      total: 1,
      categories: [
        {
          category: { _id: 'c', label: 'Kleidung' } as unknown as Doc<'categories'>,
          total: 1,
          sizes: [{ size: '98', count: 1 }],
          withoutSize: 0,
          children: [],
        },
      ],
    }).doc,
  'volunteer plan': () =>
    volunteerPlanFile({
      event,
      plan: { tasks: [shift('Kasse'), shift('Kuchen', true)], entries: [] },
      nameOf: () => 'Anna',
    }).doc,
  'packing list': () =>
    packingListFile(event.title, START, [
      {
        _id: 'r1' as Id<'reservations'>,
        number: 1,
        name: 'Erika Muster',
        confirmedAt: START,
        items: [{ title: 'Jacke', price: 5 }],
      },
    ]).doc,
  donations: () => donationListFile(event, [{ title: 'Mantel', locationLabel: 'Tisch 4' }]).doc,
  settlement: () =>
    sellerPrintoutFile('settlement', {
      event,
      seller: {
        firstName: 'Anna',
        lastName: 'Rad',
        street: '',
        zipCode: '',
        city: '',
        sellerNumber: 7,
        totalRevenue: 20,
        commission: 2,
        commissionPercent: 10,
        receivedDirectly: 0,
        intakeFee: { perItem: 0, items: 0, total: 0 },
        feeCapCredit: 0,
        payout: 18,
        paid: false,
      },
      items: [
        {
          title: 'Jacke',
          price: 20,
          status: 'sold',
          productCategory: 'c',
          sale: { totalAmount: 20 },
        },
      ],
      categories: [],
    }).doc,
};

const texts = ({ shapes }: PreviewPage) =>
  shapes.flatMap((shape) => ('text' in shape ? [shape.text] : []));

describe('the preview of a print', () => {
  it.each(Object.keys(PRINTS))('knows everything that is drawn: %s', (name) => {
    const doc = PRINTS[name]();
    for (let number = 1; number <= doc.getNumberOfPages(); number += 1) {
      const page = previewPage(doc, number);
      expect(page.skipped).toEqual([]);
      expect(page.shapes.length).toBeGreaterThan(0);
      for (const shape of page.shapes) {
        if ('d' in shape) expect(shape.d).not.toMatch(/NaN|undefined/);
        // On the paper, also what is aligned to the right or in the middle
        else expect(shape.x >= 0 && shape.x < page.width && shape.y < page.height).toBe(true);
      }
    }
  });

  it('reads the texts as they were written, brackets, umlauts and signs included', () => {
    const doc = new jsPDF({ unit: 'mm' });
    doc.text('Größe (104) \\ 8,50 € – „neu“', 10, 20);
    const page = previewPage(doc);
    expect(texts(page)).toEqual(['Größe (104) \\ 8,50 € – „neu“']);
    const [shape] = page.shapes;
    // 10 mm from the left and 20 mm from the top, in points
    expect(shape).toMatchObject({ x: 28.35, y: 56.69 });
  });

  it('keeps font, size and colour, and the lines of a longer text', () => {
    const doc = new jsPDF({ unit: 'mm' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.setTextColor(255, 0, 0);
    doc.text(['eins', 'zwei'], 10, 20);
    const [first, second] = previewPage(doc).shapes;
    expect(first).toMatchObject({ text: 'eins', bold: true, size: 20, color: 'rgb(255 0 0)' });
    expect(second).toMatchObject({ text: 'zwei' });
    expect((second as { y: number }).y).toBeGreaterThan((first as { y: number }).y);
  });

  it('names what it does not know', () => {
    const doc = new jsPDF();
    doc.saveGraphicsState();
    expect(previewPage(doc).skipped).toEqual(['q']);
  });
});
