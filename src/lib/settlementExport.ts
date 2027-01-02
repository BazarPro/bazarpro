import type { jsPDF } from 'jspdf';
import { printablePdf } from './printablePdf';
import type { SettlementExport, SettlementSale, SettlementSeller } from './api/types';
import { formatPrice } from './utils';
import i18n from '../i18n';
import { dateLocale } from '../i18n/format';
import { saveFile, savePdf } from './saveFile';
import { drawTable, fileSlug, toCsv } from './pdfTable';
import { sellerAddress, sellerName } from './proofOfOffersPdf';

/**
 * The settlement of a bazaar for the organizers' records (§ 147 AO, #173): the sellers
 * with totals and payout, and every sale. As PDF, and as two CSV tables.
 */

function text(key: string, values?: Record<string, unknown>): string {
  return i18n.t(`export.${key}` as never, { ns: 'organizer', ...values }) as string;
}

function formatDate(timestamp: number, withTime = false): string {
  return new Date(timestamp).toLocaleString(dateLocale(), {
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' } : {}),
  });
}

const number = (value: number | undefined) => (value !== undefined ? String(value) : '–');
const sum = <T>(rows: T[], get: (row: T) => number) => rows.reduce((a, row) => a + get(row), 0);

type Settled = Pick<SettlementExport, 'event' | 'sellers'>;

/** Columns only some bazaars need, after the item fee; with them the payout adds up */
export const EXTRA_COLUMNS = {
  /** At every event with a cap (#301), so the layout does not change with the first credit */
  feeCap: {
    value: (seller: SettlementSeller) => seller.feeCapCredit ?? 0,
    always: ({ event }: Settled) => event.maxFeesPerSeller !== undefined,
  },
  prepaidFee: {
    value: (seller: SettlementSeller) => seller.prepaidFee ?? 0,
    always: () => false,
  },
  payoutRounding: {
    value: (seller: SettlementSeller) => seller.payoutRounding ?? 0,
    always: () => false,
  },
};
export type ExtraColumn = keyof typeof EXTRA_COLUMNS;

export const extraColumns = (settlement: Settled): ExtraColumn[] =>
  (Object.keys(EXTRA_COLUMNS) as ExtraColumn[]).filter(
    (key) =>
      EXTRA_COLUMNS[key].always(settlement) ||
      settlement.sellers.some((seller) => Math.abs(EXTRA_COLUMNS[key].value(seller)) > 0.005)
  );

/** Index of the extra columns, right after the item fee */
const EXTRA_AT = 6;
const withExtras = (row: string[], extras: string[]) => [
  ...row.slice(0, EXTRA_AT),
  ...extras,
  ...row.slice(EXTRA_AT),
];

/** The bazaar has fee groups (#302): the CSV gets a column, the PDF names it with the seller */
export const hasGroupColumn = ({ event, sellers }: Pick<SettlementExport, 'event' | 'sellers'>) =>
  !!event.feeGroups || sellers.some((seller) => seller.feeGroup);

export function sellerHeaders(extras: ExtraColumn[] = [], group = false): string[] {
  const headers = withExtras(
    [
      text('number'),
      text('seller'),
      text('address'),
      text('revenue'),
      text('commission'),
      text('intakeFee'),
      text('payout'),
      text('paid'),
    ],
    extras.map((key) => text(key))
  );
  return group ? [...headers, text('feeGroup')] : headers;
}

/**
 * `group`: "column" adds the fee group as last column, "name" after the seller's name
 * (the PDF, whose columns are fixed).
 */
export function sellerRows(
  sellers: SettlementSeller[],
  extras: ExtraColumn[] = [],
  group: 'column' | 'name' | false = false
): string[][] {
  return sellers.map((seller) => {
    const name = sellerName(seller);
    const row = withExtras(
      [
        number(seller.sellerNumber),
        group === 'name' && seller.feeGroup ? `${name} (${seller.feeGroup})` : name,
        sellerAddress(seller),
        formatPrice(seller.revenue),
        formatPrice(seller.commission),
        formatPrice(seller.intakeFee),
        formatPrice(seller.payout),
        text(seller.paid ? (seller.paidByTransfer ? 'transferred' : 'yes') : 'no'),
      ],
      extras.map((key) => formatPrice(EXTRA_COLUMNS[key].value(seller)))
    );
    return group === 'column' ? [...row, seller.feeGroup ?? ''] : row;
  });
}

function sellerTotals(sellers: SettlementSeller[], extras: ExtraColumn[]): string[] {
  return withExtras(
    [
      '',
      text('total'),
      '',
      formatPrice(sum(sellers, (s) => s.revenue)),
      formatPrice(sum(sellers, (s) => s.commission)),
      formatPrice(sum(sellers, (s) => s.intakeFee)),
      formatPrice(sum(sellers, (s) => s.payout)),
      '',
    ],
    extras.map((key) => formatPrice(sum(sellers, EXTRA_COLUMNS[key].value)))
  );
}

export function saleHeaders(): string[] {
  return [
    text('soldAt'),
    text('number'),
    text('item'),
    text('category'),
    text('listPrice'),
    text('salePrice'),
    text('priceSource'),
    text('commission'),
    // Before the intake fee, so not what the seller table calls the payout (#495)
    text('salePayout'),
  ];
}

/** Where the price came from; a direct sale was paid to the seller, its 0 € is no omission */
function sourceText({ priceSource, discountPercent, directSale }: SettlementSale): string {
  const source =
    priceSource === 'list' && discountPercent
      ? text('discount', { percent: discountPercent })
      : text(`source.${priceSource}`);
  return directSale ? `${source}, ${text('direct')}` : source;
}

export function saleRows(sales: SettlementSale[]): string[][] {
  return sales.map((sale) => [
    formatDate(sale.soldAt, true),
    number(sale.sellerNumber),
    sale.title,
    sale.category,
    formatPrice(sale.listPrice),
    formatPrice(sale.totalAmount),
    sourceText(sale),
    formatPrice(sale.commission),
    formatPrice(sale.payout),
  ]);
}

function saleTotals(sales: SettlementSale[]): string[] {
  return [
    text('total'),
    '',
    '',
    '',
    formatPrice(sum(sales, (s) => s.listPrice)),
    formatPrice(sum(sales, (s) => s.totalAmount)),
    '',
    formatPrice(sum(sales, (s) => s.commission)),
    formatPrice(sum(sales, (s) => s.payout)),
  ];
}

/** Column widths in mm on A4 landscape (297 mm minus margins). */
export function sellerColumns(extras = 0): number[] {
  const seller = extras > 2 ? 40 : 50;
  // The address makes room for the extra columns
  return withExtraWidths([12, seller, 140 - seller - 23 * extras, 25, 25, 28, 25, 22], extras);
}
const withExtraWidths = (row: number[], extras: number) => [
  ...row.slice(0, EXTRA_AT),
  ...Array<number>(extras).fill(23),
  ...row.slice(EXTRA_AT),
];
export const SALE_COLUMNS = [32, 12, 70, 45, 22, 24, 24, 22, 26];
const MARGIN = 10;

export function buildSettlementPdf(settlement: SettlementExport): jsPDF {
  const doc = printablePdf({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const { event, sellers, sales } = settlement;

  doc.setFontSize(14);
  doc.text(text('title', { event: event.title }), MARGIN, 14);
  doc.setFontSize(9);
  doc.text(
    text(event.minCommission ? 'subtitleLeast' : 'subtitle', {
      location: event.location,
      date: formatDate(event.startDate),
      commission: formatPrice(event.commission, 0),
      least: formatPrice(event.minCommission ?? 0),
      created: formatDate(Date.now(), true),
    }),
    MARGIN,
    20
  );

  const section = (title: string, y: number) => {
    if (y > doc.internal.pageSize.getHeight() - 30) {
      doc.addPage();
      y = MARGIN;
    }
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text(title, MARGIN, y + 5);
    doc.setFontSize(8);
    return y + 8;
  };

  let y = section(text('sellers', { count: sellers.length }), 26);
  const extras = extraColumns(settlement);
  y = drawTable(doc, {
    columns: sellerColumns(extras.length),
    headers: sellerHeaders(extras),
    rows: [
      ...sellerRows(sellers, extras, hasGroupColumn(settlement) && 'name'),
      sellerTotals(sellers, extras),
    ],
    y,
    margin: MARGIN,
  });
  y = section(text('sales', { count: sales.length }), y + 6);
  drawTable(doc, {
    columns: SALE_COLUMNS,
    headers: saleHeaders(),
    rows: [...saleRows(sales), saleTotals(sales)],
    y,
    margin: MARGIN,
  });
  return doc;
}

export function downloadSettlementPdf(settlement: SettlementExport) {
  return savePdf(buildSettlementPdf(settlement), `${fileName(settlement, 'fileName')}.pdf`);
}

export function sellersCsv(settlement: SettlementExport): string {
  const extras = extraColumns(settlement);
  const group = hasGroupColumn(settlement);
  return toCsv([
    sellerHeaders(extras, group),
    ...sellerRows(settlement.sellers, extras, group && 'column'),
  ]);
}

export function salesCsv(settlement: SettlementExport): string {
  return toCsv([saleHeaders(), ...saleRows(settlement.sales)]);
}

export function downloadSettlementCsv(settlement: SettlementExport, table: 'sellers' | 'sales') {
  const csv = table === 'sellers' ? sellersCsv(settlement) : salesCsv(settlement);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const name = table === 'sellers' ? 'fileNameSellers' : 'fileNameSales';
  return saveFile(blob, `${fileName(settlement, name)}.csv`);
}

function fileName(settlement: SettlementExport, key: string): string {
  return fileSlug(text(key), settlement.event.title);
}
