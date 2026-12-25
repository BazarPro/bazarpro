import { jsPDF } from 'jspdf';
import i18n from '../i18n';
import { categoryName } from '../i18n/categories';
import { dateLocale } from '../i18n/format';
import { drawTable, fileSlug } from './pdfTable';
import { savePdf } from './saveFile';
import type { SetupCategory, SetupMode } from './setupCounts';

/** The plan for the set-up on paper (#424): numbers only, nothing about sellers. */
interface PrintedPlan {
  title: string;
  mode: SetupMode;
  /** When the numbers were counted */
  at: Date;
  total: number;
  categories: SetupCategory[];
}

const MARGIN = 12;
/** Column widths in mm on A4 portrait (210 mm minus margins) */
const COLUMNS = [52, 110, 24];

const text = (key: string, values?: Record<string, unknown>) =>
  i18n.t(`setupPlan.${key}` as never, { ns: 'organizer', ...values }) as string;

export function setupPlanRows({ category, children, ...own }: SetupCategory): string[][] {
  const row = (
    name: string,
    { sizes, withoutSize, total }: Omit<SetupCategory, 'category' | 'children'>
  ) => [
    name,
    [
      ...sizes.map(({ size, count }) => `${size}: ${count}`),
      ...(withoutSize > 0 ? [`${text('withoutSize')}: ${withoutSize}`] : []),
    ].join('   '),
    String(total),
  ];
  if (children.length === 0) return [row(categoryName(category), own)];
  // Items left at the main category from before it had sub-categories
  const direct = own.total - children.reduce((sum, child) => sum + child.total, 0);
  return [
    ...(direct > 0 ? [row(text('direct'), { ...own, total: direct })] : []),
    ...children.map((child) => row(categoryName(child.category), child)),
  ];
}

export function buildSetupPlanPdf({ title, mode, at, total, categories }: PrintedPlan): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  const heading = doc.splitTextToSize(`${text('title')} · ${title}`, 186) as string[];
  doc.text(heading, MARGIN, 18);
  let y = 19 + heading.length * 7;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  const time = at.toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' });
  doc.text(`${text('asOf', { time })} · ${text(`counted.${mode}`)}`, MARGIN, y);
  doc.text(text('total', { count: total }), MARGIN, y + 5);
  y += 15;
  for (const entry of categories) {
    // The heading stays with its first rows
    if (y > 260) {
      doc.addPage();
      y = MARGIN + 6;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(`${categoryName(entry.category)} (${entry.total})`, MARGIN, y);
    doc.setFontSize(10);
    y =
      drawTable(doc, {
        columns: COLUMNS,
        headers: [text('pdfCategory'), text('pdfSizes'), text('pdfTotal')],
        rows: setupPlanRows(entry),
        y: y + 2,
        margin: MARGIN,
      }) + 10;
  }
  return doc;
}

export function downloadSetupPlan(plan: PrintedPlan) {
  return savePdf(buildSetupPlanPdf(plan), `${fileSlug(text('pdfFile'), plan.title)}.pdf`);
}
