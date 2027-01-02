import type { jsPDF } from 'jspdf';
import { printablePdf } from './printablePdf';
import type { PrintPage } from './payoutPrints';

/** The pages of payoutPrints.ts as A4 PDF. */
export function buildPayoutPdf(pages: PrintPage[], compress = true): jsPDF {
  const doc = printablePdf({ orientation: 'portrait', unit: 'mm', format: 'a4', compress });
  pages.forEach((page, index) => {
    if (index > 0) doc.addPage();
    for (const line of page.lines) {
      doc.setDrawColor(line.cut ? 200 : 120);
      doc.setLineWidth(line.cut ? 0.1 : 0.2);
      doc.line(line.x1, line.y1, line.x2, line.y2);
    }
    for (const { text, x, y, pt, bold, align } of page.texts) {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(pt);
      doc.text(text, x, y, { align });
    }
  });
  return doc;
}
