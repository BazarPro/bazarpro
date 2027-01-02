import type { LabelFormat } from '../shared/constants';
import { LABEL_LAYOUTS } from './labelLayout';
import type { LabelData } from './labelSheets';
import { buildLabelsPdf } from './productQRCodePdf';
import { savePdf } from './saveFile';

/** One sheet full of the training labels, in turn: a set for every cash desk. */
export async function downloadTrainingLabels(
  labels: LabelData[],
  format: LabelFormat,
  fileName: string
): Promise<void> {
  const { cols, rows } = LABEL_LAYOUTS[format];
  const sheet = Array.from({ length: cols * rows }, (_, i) => labels[i % labels.length]);
  await savePdf(buildLabelsPdf(sheet, format), fileName);
}
