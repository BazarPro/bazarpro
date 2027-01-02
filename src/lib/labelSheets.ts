import type { LabelFormat } from '../shared/constants';
import type { ApiClient } from './api/client';
import { api } from './api/functions';
import type { Id } from './api/types';
import { LABEL_LAYOUTS, type LabelText } from './labelLayout';

/** What is printed on label sheets, without jsPDF: productQRCodePdf.ts makes the PDF of it. */

/** MAX_LABELS in backend/src/modules/labels.rs */
const LABELS_PER_REQUEST = 500;

export interface LabelData extends LabelText {
  productId: Id<'products'>;
  /** Never printed or changed since, and not handed in yet; older backends do not say */
  missing?: boolean;
}

/** The labels of one format; formats never share a sheet. */
export interface LabelSection {
  format: LabelFormat;
  labels: LabelData[];
  /** The first free place on a sheet that is partly used, counted from 1 row by row */
  startAt?: number;
}

export const labelsPerPage = (format: LabelFormat) =>
  LABEL_LAYOUTS[format].cols * LABEL_LAYOUTS[format].rows;

/** The first free place as it can be: a whole number on the sheet. */
export const clampStart = (startAt: number | undefined, format: LabelFormat): number =>
  Math.min(Math.max(Math.trunc(startAt ?? 1) || 1, 1), labelsPerPage(format));

/** How many sheets the labels of one format fill. */
export const pageCount = ({ format, labels, startAt }: LabelSection): number =>
  labels.length === 0
    ? 0
    : Math.ceil((labels.length + clampStart(startAt, format) - 1) / labelsPerPage(format));

/** One sheet of the section, counted from 0, as a section of its own */
export function labelPage(section: LabelSection, page: number): LabelSection {
  const { format, labels } = section;
  const skipped = clampStart(section.startAt, format) - 1;
  const perPage = labelsPerPage(format);
  return {
    format,
    labels: labels.slice(Math.max(0, page * perPage - skipped), (page + 1) * perPage - skipped),
    startAt: page === 0 ? skipped + 1 : 1,
  };
}

/**
 * What goes on the labels (sorting code, size, price) by the sheet of the bazaar. With
 * `eventId` for that bazaar; without, each item for its current or next one.
 */
export async function loadLabels(
  client: ApiClient,
  productIds: Id<'products'>[],
  eventId?: Id<'events'>
): Promise<LabelSection[]> {
  const byFormat = new Map<LabelFormat, LabelData[]>();
  // The backend answers for a limited number of items at once
  for (let i = 0; i < productIds.length; i += LABELS_PER_REQUEST) {
    const data = await client.query(api.labels.getLabelData, {
      productIds: productIds.slice(i, i + LABELS_PER_REQUEST),
      eventId,
    });
    for (const label of data.labels) {
      const format = label.format ?? data.format;
      const group = byFormat.get(format);
      if (group) group.push(label);
      else byFormat.set(format, [label]);
    }
  }
  return [...byFormat].map(([format, labels]) => ({ format, labels }));
}

/** "Label missing" goes away for these items; the PDF is there even if this fails. */
export async function markPrinted(
  client: ApiClient,
  productIds: Id<'products'>[],
  eventId?: Id<'events'>
): Promise<void> {
  try {
    for (let i = 0; i < productIds.length; i += LABELS_PER_REQUEST) {
      await client.mutation(api.labels.markPrinted, {
        productIds: productIds.slice(i, i + LABELS_PER_REQUEST),
        eventId,
      });
    }
  } catch {
    // An older backend without the mark, or offline: only the hint stays
  }
}
