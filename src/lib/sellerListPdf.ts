import type { jsPDF } from 'jspdf';
import i18n from '../i18n';
import type { Doc, VendorWithCalculations } from './api/types';
import { startListPdf } from './listPdf';
import { drawTable, fileSlug } from './pdfTable';
import type { PrintFile } from './pdfPreview';
import { formatDateTimeDE } from './utils';

/** The sellers on paper: to tick off at the table, also without the app */

const MARGIN = 14;
/** Column widths in mm on A4 portrait; the first one is to tick off */
const COLUMNS = [10, 18, 104, 50];

const text = (key: string, values?: Record<string, unknown>) =>
  i18n.t(`sellerList.${key}` as never, { ns: 'organizer', ...values }) as string;

type ListedSeller = Pick<
  VendorWithCalculations,
  'name' | 'sellerNumber' | 'itemsAnnounced' | 'itemsAccepted'
>;

/** By number, as the baskets stand; how many items each registered and handed in */
export const sellerRows = (sellers: ListedSeller[]): string[][] =>
  [...sellers]
    .sort((a, b) => (a.sellerNumber ?? Infinity) - (b.sellerNumber ?? Infinity) || 0)
    .map(({ name, sellerNumber, itemsAnnounced = 0, itemsAccepted = 0 }) => [
      '',
      sellerNumber === undefined ? '' : String(sellerNumber),
      name ?? '-',
      itemsAccepted > 0
        ? text('accepted', { count: itemsAccepted, total: itemsAccepted + itemsAnnounced })
        : String(itemsAnnounced),
    ]);

export function buildSellerListPdf(
  event: Pick<Doc<'events'>, 'title'>,
  sellers: ListedSeller[]
): jsPDF {
  const { doc, y } = startListPdf(
    `${text('title')} · ${event.title}`,
    [text('count', { count: sellers.length, time: formatDateTimeDE(Date.now()) })],
    MARGIN
  );
  drawTable(doc, {
    columns: COLUMNS,
    headers: ['', text('number'), text('name'), text('items')],
    rows: sellerRows(sellers),
    y: y - 5,
    margin: MARGIN,
  });
  return doc;
}

export const sellerListFile = (
  event: Pick<Doc<'events'>, 'title'>,
  sellers: ListedSeller[]
): PrintFile => ({
  doc: buildSellerListPdf(event, sellers),
  name: `${fileSlug(text('title'), event.title)}.pdf`,
});
