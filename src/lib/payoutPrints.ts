import type { Payout, PayoutOverview } from './api/types';
import { helveticaWidth } from './labelFontMetrics';
import { MM_PER_PT, PAGE_HEIGHT, PAGE_WIDTH } from './labelLayout';
import { openCashPayouts } from './payouts';
import { formatDateTimeDE, formatPrice } from './utils';
import i18n from '../i18n';

/**
 * What the envelope labels and the signature list look like (#429), in mm on A4: laid out
 * once, drawn on the screen (PrintedPage) and into the PDF (payoutPrintsPdf.ts).
 */

export interface PageText {
  text: string;
  x: number;
  /** Baseline */
  y: number;
  pt: number;
  bold?: boolean;
  align?: 'center' | 'right';
}

export interface PageLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Lighter, to cut along */
  cut?: boolean;
}

export interface PrintPage {
  texts: PageText[];
  lines: PageLine[];
}

export type PayoutPrint = 'labels' | 'list';

export interface LabelOptions {
  name: boolean;
  amount: boolean;
}

type PrintData = Pick<PayoutOverview, 'title' | 'asOf' | 'payouts'>;

function text(key: string, values?: Record<string, unknown>): string {
  return i18n.t(`payouts.print.${key}` as never, { ns: 'organizer', ...values }) as string;
}

const widthOf = (line: string, pt: number, bold = false) =>
  helveticaWidth(line, bold) * pt * MM_PER_PT;

/** The font of the PDF knows Western European letters only: "Łukasz" is "Lukasz". */
function printable(line: string): string {
  return [...line.normalize('NFC')]
    .map((char) => {
      if (/[\x20-\x7e\xa0-\xff€–„“’]/.test(char)) return char;
      if (char === 'ł') return 'l';
      if (char === 'Ł') return 'L';
      if (char === 'đ') return 'd';
      if (char === 'Đ') return 'D';
      if (char === 'ı') return 'i';
      const plain = char.normalize('NFD').replace(/\p{M}/gu, '');
      return /^[\x20-\x7e]+$/.test(plain) ? plain : '?';
    })
    .join('');
}

/** As large as fits up to `pt`, below `min` cut off with "...". */
function fitted(line: string, maxWidth: number, pt: number, min: number, bold = false) {
  const size = Math.max(min, Math.min(pt, (pt * maxWidth) / widthOf(line, pt, bold)));
  let shown = line;
  while (shown.length > 1 && widthOf(shown, size, bold) > maxWidth + 0.01) {
    shown = `${shown.replace(/\.\.\.$/, '').slice(0, -1)}...`;
  }
  return { text: shown, pt: size };
}

const number = (payout: Payout) =>
  payout.sellerNumber !== undefined ? String(payout.sellerNumber) : '–';

/** The common sheet of 24 labels, 70 × 37 mm without a margin; also for plain paper */
const COLUMNS = 3;
const ROWS = 8;
const LABEL_HEIGHT = 37;
const LABEL_WIDTH = PAGE_WIDTH / COLUMNS;
const SHEET_TOP = (PAGE_HEIGHT - ROWS * LABEL_HEIGHT) / 2;
/** Most printers leave the outer 5 mm of the paper empty */
const LABEL_PADDING = 7;

function cutLines(): PageLine[] {
  const lines: PageLine[] = [];
  for (let row = 0; row <= ROWS; row += 1) {
    const y = SHEET_TOP + row * LABEL_HEIGHT;
    lines.push({ x1: 0, y1: y, x2: PAGE_WIDTH, y2: y, cut: true });
  }
  for (let column = 1; column < COLUMNS; column += 1) {
    const x = column * LABEL_WIDTH;
    lines.push({ x1: x, y1: SHEET_TOP, x2: x, y2: PAGE_HEIGHT - SHEET_TOP, cut: true });
  }
  return lines;
}

/** One label per cash payout: the number, large, and what was chosen below. */
export function labelPages(data: PrintData, options: LabelOptions): PrintPage[] {
  const perPage = COLUMNS * ROWS;
  const pages: PrintPage[] = [];
  const width = LABEL_WIDTH - 2 * LABEL_PADDING;
  openCashPayouts(data).payouts.forEach((payout, index) => {
    const place = index % perPage;
    if (place === 0) pages.push({ texts: [], lines: cutLines() });
    // Without a number the name is the only thing that says whose envelope it is
    const named = options.name || payout.sellerNumber === undefined;
    const rows: { text: string; pt: number; bold: boolean }[] = [];
    if (payout.sellerNumber !== undefined) {
      rows.push({
        ...fitted(text('labelNumber', { number: payout.sellerNumber }), width, 30, 14, true),
        bold: true,
      });
    }
    if (named) rows.push({ ...fitted(printable(payout.name), width, 13, 9), bold: false });
    if (options.amount) {
      rows.push({
        ...fitted(`${formatPrice(payout.amount)} €`, width, 17, 11, true),
        bold: true,
      });
    }
    // The rows as one block in the middle of the label; a capital is about 0.72 of the size
    const gap = 3;
    const heights = rows.map((row) => row.pt * MM_PER_PT * 0.72);
    const block = heights.reduce((sum, height) => sum + height, 0) + gap * (rows.length - 1);
    const left = (place % COLUMNS) * LABEL_WIDTH;
    let y = SHEET_TOP + Math.floor(place / COLUMNS) * LABEL_HEIGHT + (LABEL_HEIGHT - block) / 2;
    rows.forEach((row, line) => {
      y += heights[line];
      pages[pages.length - 1].texts.push({
        ...row,
        x: left + LABEL_WIDTH / 2,
        y,
        align: 'center',
      });
      y += gap;
    });
  });
  return pages;
}

const MARGIN = 15;
const LIST_TOP = 42;
const ROW_HEIGHT = 12;
const LIST_ROWS = Math.floor((PAGE_HEIGHT - LIST_TOP - MARGIN - 6) / ROW_HEIGHT);
const NUMBER_RIGHT = MARGIN + 18;
const AMOUNT_RIGHT = NUMBER_RIGHT + 36;
const SIGN_LEFT = AMOUNT_RIGHT + 10;
const RIGHT = PAGE_WIDTH - MARGIN;

/**
 * Number, amount and a line to sign on. It goes round among the sellers, so nothing else is
 * on it: no name, no contact, no revenue, and no sum of all.
 */
export function signaturePages(data: PrintData): PrintPage[] {
  const { payouts, count } = openCashPayouts(data);
  const total = Math.ceil(count / LIST_ROWS);
  return Array.from({ length: total }, (_, index) => {
    const rows = payouts.slice(index * LIST_ROWS, (index + 1) * LIST_ROWS);
    const headline = LIST_TOP - 3;
    const texts: PageText[] = [
      {
        ...fitted(
          printable(text('listTitle', { event: data.title })),
          RIGHT - MARGIN,
          16,
          10,
          true
        ),
        x: MARGIN,
        y: 21,
        bold: true,
      },
      {
        text: `${text('payouts', { count })} · ${text('asOf', { time: formatDateTimeDE(data.asOf) })}`,
        x: MARGIN,
        y: 28,
        pt: 10,
      },
      { text: text('number'), x: NUMBER_RIGHT, y: headline, pt: 10, bold: true, align: 'right' },
      { text: text('amount'), x: AMOUNT_RIGHT, y: headline, pt: 10, bold: true, align: 'right' },
      { text: text('signature'), x: SIGN_LEFT, y: headline, pt: 10, bold: true },
      {
        text: text('page', { page: index + 1, pages: total }),
        x: RIGHT,
        y: PAGE_HEIGHT - MARGIN + 3,
        pt: 9,
        align: 'right',
      },
    ];
    const lines: PageLine[] = [{ x1: MARGIN, y1: LIST_TOP, x2: RIGHT, y2: LIST_TOP }];
    rows.forEach((payout, row) => {
      const y = LIST_TOP + (row + 1) * ROW_HEIGHT;
      texts.push(
        { text: number(payout), x: NUMBER_RIGHT, y: y - 3.5, pt: 13, bold: true, align: 'right' },
        {
          text: `${formatPrice(payout.amount)} €`,
          x: AMOUNT_RIGHT,
          y: y - 3.5,
          pt: 13,
          align: 'right',
        }
      );
      lines.push({ x1: MARGIN, y1: y, x2: RIGHT, y2: y });
    });
    return { texts, lines };
  });
}

export function printPages(print: PayoutPrint, data: PrintData, options: LabelOptions) {
  return print === 'labels' ? labelPages(data, options) : signaturePages(data);
}
