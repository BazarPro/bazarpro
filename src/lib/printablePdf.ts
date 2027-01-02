import { jsPDF, type jsPDFOptions } from 'jspdf';
import { printable } from './printable';

/** jsPDF passes lines, each alone or with its place */
type Lines = string | number | Lines[];

const clean = (text: Lines): Lines =>
  Array.isArray(text) ? text.map(clean) : typeof text === 'string' ? printable(text) : text;

/**
 * A PDF in Helvetica. Its font knows Western European letters only and prints others as
 * something else ("Yılmaz" as "Y1lmaz"), so every text goes through `printable` first.
 */
export function printablePdf(options: jsPDFOptions): jsPDF {
  const doc = new jsPDF(options);
  doc.internal.events.subscribe('preProcessText', (payload: { text: Lines }) => {
    payload.text = clean(payload.text);
  });
  return doc;
}
