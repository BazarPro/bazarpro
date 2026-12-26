import { jsPDF } from 'jspdf';
import i18n from '../i18n';
import { resolveEventFeatures } from '../shared/eventFeatures';
import type { Doc } from './api/types';
import { drawTable, fileSlug } from './pdfTable';
import { savePdf } from './saveFile';
import { formatDateTimeDE } from './utils';

/**
 * The donated items on paper (#495): goes with them to whoever gets them, so it names no
 * sellers.
 */

const MARGIN = 14;
const WIDTH = 210 - 2 * MARGIN;
/** Column widths in mm on A4 portrait; the first one is to tick off */
const COLUMNS = [10, 112, 60];

export interface DonatedItem {
  title: string;
  locationLabel?: string;
}

const text = (key: string, values?: Record<string, unknown>) =>
  i18n.t(`donationList.${key}` as never, { ns: 'leftovers', ...values }) as string;

export const donationRows = (items: DonatedItem[]): string[][] =>
  items.map((item) => ['', item.title, item.locationLabel ?? '']);

export function buildDonationListPdf(
  event: Pick<Doc<'events'>, 'title' | 'startDate' | 'features'>,
  items: DonatedItem[]
): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold').setFontSize(16);
  const heading = doc.splitTextToSize(`${text('title')} · ${event.title}`, WIDTH) as string[];
  doc.text(heading, MARGIN, 20);
  let y = 20 + heading.length * 7;
  doc.setFont('helvetica', 'normal').setFontSize(11);
  const { donationPurpose } = resolveEventFeatures(event);
  for (const line of [
    donationPurpose && text('purpose', { purpose: donationPurpose }),
    text('count', { count: items.length, time: formatDateTimeDE(Date.now()) }),
  ]) {
    if (!line) continue;
    const lines = doc.splitTextToSize(line, WIDTH) as string[];
    doc.text(lines, MARGIN, y);
    y += lines.length * 5.5;
  }
  doc.setFontSize(10);
  y = drawTable(doc, {
    columns: COLUMNS,
    headers: ['', text('item'), text('place')],
    rows: donationRows(items),
    y: y + 2,
    margin: MARGIN,
  });
  // The signature of whoever takes them
  y += 24;
  if (y > 280) {
    doc.addPage();
    y = 40;
  }
  doc.setDrawColor(120).line(MARGIN, y, MARGIN + 110, y);
  doc.setFontSize(9).text(text('signature'), MARGIN, y + 5);
  return doc;
}

export async function downloadDonationList(
  event: Pick<Doc<'events'>, 'title' | 'startDate' | 'features'>,
  items: DonatedItem[]
) {
  await savePdf(buildDonationListPdf(event, items), `${fileSlug(text('title'), event.title)}.pdf`);
}
