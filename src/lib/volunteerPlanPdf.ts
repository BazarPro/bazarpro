import type { jsPDF } from 'jspdf';
import { printablePdf } from './printablePdf';
import i18n from '../i18n';
import { sharedLocale } from '../i18n/format';
import {
  byDay,
  freePlaces,
  taskTime,
  type PlanningEvent,
  type VolunteerEntry,
  type VolunteerPlan,
  type VolunteerTask,
} from '../shared/volunteers';
import { drawTable, fileSlug } from './pdfTable';
import type { PrintFile } from './pdfPreview';

/** The volunteer plan on paper, to hang up: names, and a line to write on per free place. */

interface PrintedPlan {
  event: PlanningEvent;
  plan: VolunteerPlan;
  nameOf: (entry: VolunteerEntry) => string;
}

const MARGIN = 12;
/** Column widths in mm on A4 portrait (210 mm minus margins) */
const COLUMNS = [32, 64, 90];
const LINE = '____________________';
/** A supply list for 60 cakes does not need 60 lines */
const MAX_LINES = 8;

const text = (key: string) => i18n.t(key as never, { ns: 'volunteers' }) as string;

export function volunteerPlanRows(
  tasks: VolunteerTask[],
  { plan, nameOf }: Pick<PrintedPlan, 'plan' | 'nameOf'>
): string[][] {
  return tasks.map((task) => {
    const names = plan.entries
      .filter((entry) => entry.taskId === task.id)
      .map((entry) => [nameOf(entry), entry.variant].filter(Boolean).join(' · '));
    const lines = Array<string>(Math.min(MAX_LINES, freePlaces(task))).fill(LINE);
    return [
      taskTime(task, sharedLocale()),
      [task.title, task.instructions].filter(Boolean).join('\n'),
      [...names, ...lines].join('\n'),
    ];
  });
}

export function buildVolunteerPlanPdf({ event, plan, nameOf }: PrintedPlan): jsPDF {
  const doc = printablePdf({ unit: 'mm', format: 'a4' });
  const locale = sharedLocale();
  const supplies = plan.tasks.filter((task) => task.supplies);
  const sections = [
    ...byDay(
      plan.tasks.filter((task) => !task.supplies),
      locale
    ).map(({ day, tasks }) => ({ title: day, tasks })),
    ...byDay(supplies, locale).map(({ day, tasks }) => ({
      title: `${text('lists')} · ${day}`,
      tasks,
    })),
  ];
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  const title = doc.splitTextToSize(`${text('title')} · ${event.title}`, 186) as string[];
  doc.text(title, MARGIN, 18);
  let y = 20 + title.length * 7;
  for (const section of sections) {
    // The heading stays with its first rows
    if (y > 250) {
      doc.addPage();
      y = MARGIN + 6;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(section.title, MARGIN, y);
    doc.setFontSize(10);
    y =
      drawTable(doc, {
        columns: COLUMNS,
        headers: [text('pdfTime'), text('pdfTask'), text('pdfHelpers')],
        rows: volunteerPlanRows(section.tasks, { plan, nameOf }),
        y: y + 2,
        margin: MARGIN,
      }) + 10;
  }
  return doc;
}

export const volunteerPlanFile = (printed: PrintedPlan): PrintFile => ({
  doc: buildVolunteerPlanPdf(printed),
  name: `${fileSlug(text('pdfFile'), printed.event.title)}.pdf`,
});
