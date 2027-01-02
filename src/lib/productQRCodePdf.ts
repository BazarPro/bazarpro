import type { jsPDF } from 'jspdf';
import { printablePdf } from './printablePdf';
import type { ApiClient } from './api/client';
import type { Id } from './api/types';
import type { LabelFormat } from '../shared/constants';
import { clampStart, markPrinted, type LabelData, type LabelSection } from './labelSheets';
import { drawLabelQr, labelUrl } from './qrCode';
import { drawSortMark } from './sortMarkPdf';
import { savePdf } from './saveFile';
import {
  HEART_CURVES,
  HEART_TIP,
  LABEL_LAYOUTS,
  MARGIN_MM,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  planLabel,
  wrapText,
  type MeasureText,
} from './labelLayout';

/** Splits a title into up to `maxLines` lines at the font of `doc`; see wrapText. */
export function wrapTitle(
  doc: jsPDF,
  title: string,
  maxWidthMm: number,
  maxLines: number
): string[] {
  return wrapText((text) => doc.getTextWidth(text), title, maxWidthMm, maxLines);
}

interface Cell {
  x: number;
  y: number;
  width: number;
  height: number;
}

function drawCutLines(doc: jsPDF, cell: Cell): void {
  doc.setDrawColor(130);
  doc.setLineWidth(0.2);
  doc.rect(cell.x, cell.y, cell.width, cell.height);
}

/** One label as laid out in labelLayout.ts: QR code, sorting mark, texts and cut lines. */
function drawLabel(doc: jsPDF, label: LabelData, format: LabelFormat, cell: Cell): void {
  const measure: MeasureText = (text, pt, bold) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(pt);
    return doc.getTextWidth(text);
  };
  const plan = planLabel(label, format, measure);
  const { qr, mark } = plan;
  drawLabelQr(doc, labelUrl(label.productId), cell.x + qr.x, cell.y + qr.y, qr.size);
  if (label.sortCode !== undefined && mark) {
    drawSortMark(doc, label.sortCode, cell.x + mark.x, cell.y + mark.y, mark.width, mark.height);
  }
  if (plan.heart) {
    const { x, y, size } = plan.heart;
    doc.setFillColor(0, 0, 0);
    doc.lines(
      HEART_CURVES,
      cell.x + x + HEART_TIP.x * size,
      cell.y + y + HEART_TIP.y * size,
      [size, size],
      'F',
      true
    );
  }
  doc.setTextColor(0, 0, 0);
  for (const text of plan.texts) {
    doc.setFont('helvetica', text.bold ? 'bold' : 'normal');
    doc.setFontSize(text.pt);
    doc.text(text.text, cell.x + text.x, cell.y + text.y, {
      align: text.align === 'left' ? undefined : text.align,
    });
  }
  drawCutLines(doc, cell);
}

/** Says below the labels where to cut. */
function drawCutHint(doc: jsPDF): void {
  doc.setTextColor(110);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text('Entlang der grauen Linien ausschneiden', PAGE_WIDTH / 2, PAGE_HEIGHT - 4, {
    align: 'center',
  });
}

/** A4 pages with one label per item, each format on its own pages. */
export function buildLabelSheets(sections: LabelSection[], compress = true): jsPDF {
  const doc = printablePdf({ orientation: 'portrait', unit: 'mm', format: 'a4', compress });
  doc.setTextColor(0, 0, 0);
  for (const [n, { format, labels, startAt }] of sections.entries()) {
    const { cols, rows } = LABEL_LAYOUTS[format];
    const width = (PAGE_WIDTH - 2 * MARGIN_MM) / cols;
    const height = (PAGE_HEIGHT - 2 * MARGIN_MM) / rows;
    const perPage = cols * rows;
    if (n > 0) doc.addPage();
    const skipped = clampStart(startAt, format) - 1;
    for (const [i, label] of labels.entries()) {
      const place = i + skipped;
      if (i > 0 && place % perPage === 0) {
        drawCutHint(doc);
        doc.addPage();
      }
      const index = place % perPage;
      const cell = {
        x: MARGIN_MM + (index % cols) * width,
        y: MARGIN_MM + Math.floor(index / cols) * height,
        width,
        height,
      };
      drawLabel(doc, label, format, cell);
    }
    drawCutHint(doc);
  }
  return doc;
}

/** All labels in one format, see `buildLabelSheets`. */
export function buildLabelsPdf(
  labels: LabelData[],
  format: LabelFormat,
  startAt = 1,
  compress = true
): jsPDF {
  return buildLabelSheets([{ format, labels, startAt }], compress);
}

export const LABELS_FILE = 'BazarPro-Etiketten.pdf';

/** Downloads the labels; the items no longer count as "label missing" afterwards. */
export async function downloadLabels(
  client: ApiClient,
  sections: LabelSection[],
  eventId?: Id<'events'>
): Promise<number> {
  const printed = sections.flatMap(({ labels }) => labels.map((label) => label.productId));
  if (printed.length === 0) return 0;
  await savePdf(buildLabelSheets(sections), LABELS_FILE);
  await markPrinted(client, printed, eventId);
  return printed.length;
}
