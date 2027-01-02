import type { jsPDF } from 'jspdf';
import { printablePdf } from './printablePdf';

// Not in pdfTable.ts: pages that only need a file name or a CSV would load jsPDF with it

const PAGE_WIDTH = 210;

/**
 * An A4 page for a list on paper: its heading and the lines under it. Returns where the list
 * starts.
 */
export function startListPdf(
  heading: string,
  lines: (string | false | undefined)[],
  margin = 12
): { doc: jsPDF; y: number } {
  const doc = printablePdf({ unit: 'mm', format: 'a4' });
  const wrap = (text: string) => doc.splitTextToSize(text, PAGE_WIDTH - 2 * margin) as string[];
  doc.setFont('helvetica', 'bold').setFontSize(16);
  const title = wrap(heading);
  doc.text(title, margin, 18);
  let y = 18 + title.length * 7;
  doc.setFont('helvetica', 'normal').setFontSize(10);
  for (const line of lines) {
    if (!line) continue;
    const wrapped = wrap(line);
    doc.text(wrapped, margin, y);
    y += wrapped.length * 5;
  }
  return { doc, y: y + 7 };
}
