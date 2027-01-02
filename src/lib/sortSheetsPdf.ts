import type { jsPDF } from 'jspdf';
import { printablePdf } from './printablePdf';
import { clashingSortCodes, compareSortCodes } from '../shared/sortCode';
import type { PrintFile } from './pdfPreview';
import { drawSortMark } from './sortMarkPdf';

const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN = 15;

export interface SortSheetSeller {
  sortCode: number;
  name: string;
  sellerNumber?: number;
}

/**
 * A4 pages with two sheets each, in sorting order: one for each seller's basket. `bazaarCodes`:
 * all codes of the bazaar, when printing only some of its baskets.
 */
export function buildSortSheetsPdf(
  sellers: SortSheetSeller[],
  clashNote = '',
  bazaarCodes = sellers.map((seller) => seller.sortCode)
): jsPDF {
  const clashing = clashingSortCodes(bazaarCodes);
  const doc = printablePdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const sheetHeight = PAGE_HEIGHT / 2;
  const sorted = [...sellers].sort((a, b) => compareSortCodes(a.sortCode, b.sortCode));
  for (const [i, seller] of sorted.entries()) {
    if (i > 0 && i % 2 === 0) doc.addPage();
    const y = (i % 2) * sheetHeight;
    drawSortMark(doc, seller.sortCode, MARGIN, y + MARGIN, PAGE_WIDTH - 2 * MARGIN, 90);
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(24);
    doc.text(seller.name, MARGIN, y + MARGIN + 104, { maxWidth: PAGE_WIDTH - 2 * MARGIN - 30 });
    if (seller.sellerNumber !== undefined) {
      doc.text(`Nr. ${seller.sellerNumber}`, PAGE_WIDTH - MARGIN, y + MARGIN + 104, {
        align: 'right',
      });
    }
    if (clashing.has(seller.sortCode)) {
      doc.setFontSize(13);
      doc.text(clashNote, MARGIN, y + MARGIN + 116, { maxWidth: PAGE_WIDTH - 2 * MARGIN });
    }
    if (i % 2 === 0) {
      doc.setDrawColor(190);
      doc.setLineWidth(0.1);
      doc.line(0, sheetHeight, PAGE_WIDTH, sheetHeight);
    }
  }
  return doc;
}

/** `clashNote`: printed on the sheets of baskets that differ by the extra letter only. */
export const sortSheetsFile = (sellers: SortSheetSeller[], clashNote: string): PrintFile => ({
  doc: buildSortSheetsPdf(sellers, clashNote),
  name: 'BazarPro-Sortierblaetter.pdf',
});

/** The sheet for one basket, to stick on it. */
export const basketLabelFile = (
  seller: SortSheetSeller,
  clashNote = '',
  bazaarCodes?: number[]
): PrintFile => ({
  doc: buildSortSheetsPdf([seller], clashNote, bazaarCodes),
  name: 'BazarPro-Korb-Etikett.pdf',
});
