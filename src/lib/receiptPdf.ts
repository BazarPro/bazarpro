import type { jsPDF } from 'jspdf';
import { printablePdf } from './printablePdf';
import i18n from '../i18n';
import { dateLocale } from '../i18n/format';
import type { BuyerReceipt } from './api/types';
import { fileSlug } from './pdfTable';
import { savePdf } from './saveFile';
import { formatPrice } from './utils';

const MARGIN = 15;
const WIDTH = 180;
const PRICE_WIDTH = 35;

// The colours of the app on paper
const ACCENT = '#1d4ed8';
const INK = '#0f172a';
const MUTED = '#52606d';
const TINT = '#f0f4fe';
const LINE = '#dde3ea';

const text = (key: string, values?: Record<string, unknown>) =>
  i18n.t(`receipts.${key}` as never, { ns: 'organizer', ...values }) as string;

/** The buyer's items: what was undone is no part of the purchase any more. */
export const boughtItems = <T extends Pick<BuyerReceipt, 'items'>>(receipt: T): T['items'] =>
  receipt.items.filter((item) => item.cancelledAt === undefined);

/** Why the buyer paid less than the label says (#489): the discount or the agreed price */
export function priceNote(item: BuyerReceipt['items'][number]) {
  const { listPrice, discountPercent, agreed } = item;
  if (listPrice === undefined) return undefined;
  const price = formatPrice(listPrice);
  if (discountPercent) return text('discounted', { price, percent: discountPercent });
  return text(agreed ? 'agreed' : 'reduced', { price });
}

/** A direct sale was paid at the item; card and cash are only known for the desk's part. */
export function paymentText(receipt: BuyerReceipt): string {
  const items = boughtItems(receipt);
  const direct = items.filter((item) => item.directSale).length;
  const desk = text(receipt.paymentMethod);
  if (items.length > 0 && direct === items.length) return text('direct');
  return direct > 0 ? `${desk}, ${text('direct')}` : desk;
}

export const receiptDate = (timestamp: number) =>
  new Date(timestamp).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' });

/**
 * The receipt for the buyer once more (#433). Without what only the team needs: seller
 * numbers, who sold it, undone items and what is still to be settled.
 */
export function buildReceiptPdf(receipt: BuyerReceipt): jsPDF {
  const doc = printablePdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const bottom = doc.internal.pageSize.getHeight() - MARGIN;
  let y = 24;
  const font = (size: number, bold = false, color = INK) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(color);
  };
  const wrap = (value: string, width: number) => doc.splitTextToSize(value, width) as string[];
  /** Goes on with a new page where the next part does not fit any more */
  const room = (height: number) => {
    if (y + height <= bottom) return;
    doc.addPage();
    y = MARGIN;
  };

  font(20, true);
  const title = wrap(receipt.eventTitle, WIDTH);
  doc.text(title, MARGIN, y);
  y += title.length * 8 - 1;
  font(10, false, MUTED);
  const place = wrap(receipt.eventPlace, WIDTH);
  doc.text(place, MARGIN, y);
  y += place.length * 5 + 4;

  // What the receipt is, side by side on a tinted ground
  const facts = [
    [text('receipt'), receipt.number],
    [text('date'), receiptDate(receipt.soldAt)],
    [text('payment'), paymentText(receipt)],
  ].map(([label, value]) => {
    font(11, true);
    return { label, lines: wrap(value, WIDTH / 3 - 8) };
  });
  const factsHeight = 13 + Math.max(...facts.map(({ lines }) => lines.length)) * 5;
  doc.setFillColor(TINT);
  doc.roundedRect(MARGIN, y, WIDTH, factsHeight, 3, 3, 'F');
  facts.forEach(({ label, lines }, index) => {
    const x = MARGIN + 5 + (index * WIDTH) / 3;
    font(9, false, MUTED);
    doc.text(label, x, y + 7);
    font(11, true);
    doc.text(lines, x, y + 13);
  });
  y += factsHeight + 4;

  doc.setLineWidth(0.2);
  for (const item of boughtItems(receipt)) {
    // The fonts of a PDF have no minus sign, only the dash of the same width
    const note = priceNote(item)?.replace('−', '–');
    font(11);
    const lines = wrap(item.title, WIDTH - PRICE_WIDTH);
    const height = lines.length * 5 + (note ? 4.5 : 0) + 5;
    room(height);
    doc.text(lines, MARGIN, y + 6);
    doc.text(`${formatPrice(item.amount)} €`, MARGIN + WIDTH, y + 6, { align: 'right' });
    if (note) {
      font(9, false, MUTED);
      doc.text(note, MARGIN, y + 6 + lines.length * 5 - 0.5);
    }
    y += height;
    doc.setDrawColor(LINE);
    doc.line(MARGIN, y, MARGIN + WIDTH, y);
  }

  // The total and the note stay together
  room(28);
  doc.setDrawColor(ACCENT);
  doc.setLineWidth(0.8);
  doc.line(MARGIN, y, MARGIN + WIDTH, y);
  font(16, true);
  doc.text(text('total'), MARGIN, y + 10);
  font(16, true, ACCENT);
  doc.text(`${formatPrice(receipt.total)} €`, MARGIN + WIDTH, y + 10, { align: 'right' });
  font(9, false, MUTED);
  doc.text(wrap(text('footnote'), WIDTH), MARGIN, y + 22);
  return doc;
}

export const downloadReceipt = (receipt: BuyerReceipt) =>
  savePdf(buildReceiptPdf(receipt), `${fileSlug(text('file'), receipt.number)}.pdf`);
