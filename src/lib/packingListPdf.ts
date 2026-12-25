import { jsPDF } from 'jspdf';
import i18n from '../i18n';
import type { TeamReservation } from './api/types';
import { itemsToPack } from './packingList';
import { drawTable, fileSlug } from './pdfTable';
import { savePdf } from './saveFile';
import { formatDateTimeDE, formatPrice } from './utils';
import { sortMarkText } from '../shared/sortCode';

/** The reserved items on paper (#430): one block per pickup number, to walk through the hall. */

const MARGIN = 12;
/** Column widths in mm on A4 portrait (210 mm minus margins); the first one is to tick off */
const COLUMNS = [8, 44, 70, 42, 22];

const text = (key: string, values?: Record<string, unknown>) =>
  i18n.t(`reservations.${key}` as never, { ns: 'organizer', ...values }) as string;

/** What the label shows of the seller, e.g. "Nr. 12 · 4B 27". */
export function sellerMark(item: TeamReservation['items'][number]): string {
  return [
    item.sellerNumber === undefined ? '' : text('seller', { number: item.sellerNumber }),
    item.sortCode === undefined ? '' : sortMarkText(item.sortCode),
  ]
    .filter(Boolean)
    .join(' · ');
}

export function packingRows(reservation: TeamReservation): string[][] {
  return itemsToPack(reservation).map((item) => [
    '',
    item.locationLabel ?? '-',
    [item.title, item.internalNote].filter(Boolean).join('\n'),
    sellerMark(item),
    item.price === undefined ? '' : `${formatPrice(item.price)} €`,
  ]);
}

export function buildPackingListPdf(
  title: string,
  pickupUntil: number,
  reservations: TeamReservation[]
): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold').setFontSize(16);
  const heading = doc.splitTextToSize(`${text('packingList')} · ${title}`, 186) as string[];
  doc.text(heading, MARGIN, 18);
  let y = 18 + heading.length * 7;
  doc.setFont('helvetica', 'normal').setFontSize(10);
  doc.text(text('pickupUntil', { time: formatDateTimeDE(pickupUntil) }), MARGIN, y);
  y += 12;
  for (const reservation of reservations) {
    // The heading stays with its first rows
    if (y > 245) {
      doc.addPage();
      y = MARGIN + 6;
    }
    doc.setFont('helvetica', 'bold').setFontSize(14);
    doc.text(
      doc.splitTextToSize(`${reservation.number} · ${reservation.name}`, 186)[0] as string,
      MARGIN,
      y
    );
    doc.setFontSize(10);
    y =
      drawTable(doc, {
        columns: COLUMNS,
        headers: ['', text('place'), text('item'), text('sellerMark'), text('price')],
        rows: packingRows(reservation),
        y: y + 2,
        margin: MARGIN,
      }) + 12;
  }
  return doc;
}

export async function downloadPackingList(
  title: string,
  pickupUntil: number,
  reservations: TeamReservation[]
) {
  const doc = buildPackingListPdf(title, pickupUntil, reservations);
  await savePdf(doc, `${fileSlug(text('packingList'), title)}.pdf`);
}
