import type { jsPDF } from 'jspdf';
import { describe, expect, it, vi } from 'vitest';
import '../i18n';
import type { PurchaseReceipt } from './api/types';
import { buildReceiptPdf, downloadReceipt, paymentText, priceNote } from './receiptPdf';
import { savePdf } from './saveFile';

vi.mock('./saveFile', () => ({ savePdf: vi.fn() }));

const receipt: PurchaseReceipt = {
  _id: '7f3a92c1-0000-4000-8000-000000000000',
  number: '7F3A-92C1',
  eventTitle: 'Kinderbasar',
  eventPlace: 'Turnhalle, Ulm',
  soldAt: new Date('2026-12-05T10:12:00').getTime(),
  paymentMethod: 'cash',
  cashier: 'Lena Kasse',
  single: false,
  items: [
    { title: 'Laufrad', sellerNumber: 4711, amount: 25, directSale: false },
    { title: 'Puzzle', sellerNumber: 4711, amount: 3.5, directSale: false },
    { title: 'Zu kleine Jacke', amount: 9, directSale: false, cancelledAt: Date.now() },
  ],
  total: 28.5,
  unbooked: [{ title: 'Offener Posten', amount: 5 }],
};

/** What is written in the PDF, whatever its position */
const written = (doc: jsPDF) =>
  (doc.internal as unknown as { pages: string[][] }).pages.flat().join('\n');

describe('the receipt handed out again (#433)', () => {
  it('has the items of the purchase and their total', () => {
    const text = written(buildReceiptPdf(receipt));
    for (const part of ['7F3A-92C1', 'Kinderbasar', 'Laufrad', '25,00', 'Puzzle', '28,50', 'Bar'])
      expect(text).toContain(part);
  });
  it('leaves out what only the team needs', () => {
    const text = written(buildReceiptPdf(receipt));
    for (const part of ['Lena Kasse', '4711', 'Zu kleine Jacke', 'Offener Posten'])
      expect(text).not.toContain(part);
  });
  it('says why less was paid than the label shows (#489)', () => {
    const [bike, puzzle] = receipt.items;
    const items = [
      { ...bike, amount: 2.63, listPrice: 3.5, discountPercent: 25 },
      { ...puzzle, amount: 3, listPrice: 3.5, agreed: true },
    ];
    const doc = buildReceiptPdf({ ...receipt, items });
    // The minus sign is not in the fonts of a PDF
    expect(written(doc)).toContain('25 % Rabatt');
    expect(written(doc)).not.toContain('−');
    expect(written(doc)).toContain('Vereinbarter Preis statt 3,50');
    expect(priceNote(items[0])).toBe('3,50 € − 25 % Rabatt');
    expect(priceNote(bike)).toBeUndefined();
    // Sold offline with a discount the seller has changed since: nothing was agreed
    expect(priceNote({ ...bike, listPrice: 50 })).toBe('Statt 50,00 €');
  });
  it('continues long purchases on the next page', () => {
    const items = Array.from({ length: 80 }, (_, index) => ({
      title: `Artikel ${index}`,
      amount: 1,
      directSale: false,
    }));
    expect(buildReceiptPdf({ ...receipt, items }).getNumberOfPages()).toBeGreaterThan(1);
  });
  it('names the way of payment, apart for items paid to the seller', () => {
    const direct = { title: 'Rad', amount: 100, directSale: true };
    expect(paymentText({ ...receipt, paymentMethod: 'card' })).toBe('Karte');
    expect(paymentText({ ...receipt, items: [direct] })).toBe('Direkt beim Verkäufer');
    expect(paymentText({ ...receipt, items: [...receipt.items, direct] })).toBe(
      'Bar, Direkt beim Verkäufer'
    );
  });
  it('is saved under its number', async () => {
    await downloadReceipt(receipt);
    expect(savePdf).toHaveBeenCalledWith(expect.anything(), 'Beleg-7F3A-92C1.pdf');
  });
});
