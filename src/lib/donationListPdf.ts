import type { jsPDF } from 'jspdf';
import i18n from '../i18n';
import { resolveEventFeatures } from '../shared/eventFeatures';
import type { Doc } from './api/types';
import { startListPdf } from './listPdf';
import { drawTable, fileSlug } from './pdfTable';
import type { PrintFile } from './pdfPreview';
import { formatDateTimeDE } from './utils';

/**
 * The donated items on paper (#495): goes with them to whoever gets them, so it names no
 * sellers.
 */

const MARGIN = 14;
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
  const { donationPurpose } = resolveEventFeatures(event);
  const page = startListPdf(
    `${text('title')} · ${event.title}`,
    [
      donationPurpose && text('purpose', { purpose: donationPurpose }),
      text('count', { count: items.length, time: formatDateTimeDE(Date.now()) }),
    ],
    MARGIN
  );
  const { doc } = page;
  let y = drawTable(doc, {
    columns: COLUMNS,
    headers: ['', text('item'), text('place')],
    rows: donationRows(items),
    y: page.y - 5,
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

export const donationListFile = (
  event: Pick<Doc<'events'>, 'title' | 'startDate' | 'features'>,
  items: DonatedItem[]
): PrintFile => ({
  doc: buildDonationListPdf(event, items),
  name: `${fileSlug(text('title'), event.title)}.pdf`,
});
