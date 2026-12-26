import { jsPDF } from 'jspdf';
import i18n from '../i18n';
import { dateLocale } from '../i18n/format';
import type { BuyerReceipt } from './api/types';
import { drawTable, fileSlug } from './pdfTable';
import { savePdf } from './saveFile';
import { formatPrice } from './utils';

const MARGIN = 15;
const WIDTH = 180;
const COLUMNS = [140, 40];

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
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = 20;
  const line = (value: string, size: number, bold = false, gap = 6) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(value, WIDTH) as string[];
    doc.text(lines, MARGIN, y);
    y += (lines.length - 1) * size * 0.45 + gap;
  };
  line(text('receipt'), 18, true, 8);
  line(receipt.eventTitle, 12, true);
  line(receipt.eventPlace, 10, false, 9);
  line(`${text('number')}: ${receipt.number}`, 10);
  line(`${text('date')}: ${receiptDate(receipt.soldAt)}`, 10);
  line(`${text('payment')}: ${paymentText(receipt)}`, 10, false, 5);

  doc.setFontSize(10);
  y = drawTable(doc, {
    columns: COLUMNS,
    headers: [text('item'), text('price')],
    rows: boughtItems(receipt).map((item) => [
      // The fonts of a PDF have no minus sign, only the dash of the same width
      [item.title, priceNote(item)?.replace('−', '–')].filter(Boolean).join('\n'),
      `${formatPrice(item.amount)} €`,
    ]),
    y,
    margin: MARGIN,
  });
  // The total and the note stay together
  if (y + 20 > doc.internal.pageSize.getHeight() - MARGIN) {
    doc.addPage();
    y = MARGIN;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(text('total'), MARGIN + 1, y + 7);
  doc.text(`${formatPrice(receipt.total)} €`, MARGIN + COLUMNS[0] + 1, y + 7);
  y += 16;
  line(text('footnote'), 9);
  return doc;
}

export const downloadReceipt = (receipt: BuyerReceipt) =>
  savePdf(buildReceiptPdf(receipt), `${fileSlug(text('file'), receipt.number)}.pdf`);
