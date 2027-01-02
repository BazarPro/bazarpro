import type { jsPDF } from 'jspdf';

/**
 * A page of a PDF made here as shapes for the screen (components/print/PdfSheet.tsx), read
 * from what jsPDF wrote into it: the preview is the print itself, not a second drawing of it.
 * Knows the few operators our prints use; `skipped` names all others (pdfPreview.test.ts).
 */

export interface PreviewPath {
  d: string;
  fill?: string;
  stroke?: string;
  /** Line width in pt */
  width?: number;
}

export interface PreviewText {
  text: string;
  x: number;
  /** Baseline */
  y: number;
  size: number;
  bold: boolean;
  color: string;
}

/** In points (1/72 inch), from the upper left corner */
export interface PreviewPage {
  width: number;
  height: number;
  shapes: (PreviewPath | PreviewText)[];
  /** Operators the preview does not know */
  skipped: string[];
}

/** What a file is called and what is in it, as the print dialog takes it */
export interface PrintFile {
  doc: jsPDF;
  /** With ".pdf" */
  name: string;
}

/** The characters 0x80 to 0x9f of the fonts of a PDF (WinAnsi); the others are as in Unicode */
const WIN_ANSI = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

const decode = (written: string) =>
  written
    .slice(1, -1)
    .replace(/\\([\\()])/g, '$1')
    .replace(/[\x80-\x9f]/g, (char) => WIN_ANSI[char.charCodeAt(0) - 0x80]);

/** Strings in brackets with escaped ones inside, and everything else between spaces */
const TOKEN = /\((?:\\[\s\S]|[^\\()])*\)|[^\s()]+/g;

const channel = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255);
const color = (values: number[]) =>
  `rgb(${(values.length === 1 ? [values[0], values[0], values[0]] : values).map(channel).join(' ')})`;

const isPath = (shape: PreviewPath | PreviewText | undefined): shape is PreviewPath =>
  !!shape && 'd' in shape;

/** Helvetica bold, the only bold face of our prints; jsPDF numbers the standard fonts */
const BOLD = 'F2';

/** The page with this number, counted from 1. */
export function previewPage(doc: jsPDF, number = 1): PreviewPage {
  const { pages, pageSize, scaleFactor } = doc.internal as unknown as {
    pages: string[][];
    pageSize: { getWidth(): number; getHeight(): number };
    scaleFactor: number;
  };
  const width = pageSize.getWidth() * scaleFactor;
  const height = pageSize.getHeight() * scaleFactor;
  const shapes: PreviewPage['shapes'] = [];
  const skipped = new Set<string>();

  let operands: string[] = [];
  let path = '';
  let fill = color([0]);
  let stroke = color([0]);
  let lineWidth = 1;
  let font = { name: 'F1', size: 16 };
  let leading = 0;
  let at = { x: 0, y: 0 };

  const numbers = () => operands.map(Number);
  // Two decimals are far below what a screen shows and keep the codes of a sheet small
  const round = (value: number) => Math.round(value * 100) / 100;
  const points = () =>
    numbers()
      .map((value, index) => round(index % 2 === 0 ? value : height - value))
      .join(' ');
  const paint = (style: { fill?: string; stroke?: string }) => {
    const last = shapes.at(-1);
    // The many squares of a QR code are one shape
    if (isPath(last) && !style.stroke && !last.stroke && last.fill === style.fill) last.d += path;
    else shapes.push({ d: path, ...style, ...(style.stroke && { width: lineWidth }) });
    path = '';
  };
  const line = () => {
    at = { x: at.x, y: at.y - leading };
  };

  const operators: Record<string, () => void> = {
    w: () => (lineWidth = numbers()[0]),
    g: () => (fill = color(numbers())),
    rg: () => (fill = color(numbers())),
    G: () => (stroke = color(numbers())),
    RG: () => (stroke = color(numbers())),
    m: () => (path += `M${points()}`),
    l: () => (path += `L${points()}`),
    c: () => (path += `C${points()}`),
    h: () => (path += 'Z'),
    re: () => {
      const [x, y, w, h] = numbers();
      path += `M${round(x)} ${round(height - y)}h${round(w)}v${round(-h)}h${round(-w)}Z`;
    },
    f: () => paint({ fill }),
    S: () => paint({ stroke }),
    B: () => paint({ fill, stroke }),
    n: () => (path = ''),
    BT: () => (at = { x: 0, y: 0 }),
    ET: () => {},
    Tf: () => (font = { name: operands[0].slice(1), size: Number(operands[1]) }),
    TL: () => (leading = numbers()[0]),
    Td: () => {
      const [x, y] = numbers();
      at = { x: at.x + x, y: at.y + y };
    },
    'T*': line,
    Tj: () => {
      const text = decode(operands[0]);
      if (!text.trim()) return;
      shapes.push({
        text,
        x: round(at.x),
        y: round(height - at.y),
        size: font.size,
        bold: font.name === BOLD,
        color: fill,
      });
    },
  };

  for (const token of (pages[number] ?? []).join('\n').match(TOKEN) ?? []) {
    if (/^[-+.\d(/]/.test(token)) {
      operands.push(token);
      continue;
    }
    const run = operators[token];
    if (run) run();
    else skipped.add(token);
    operands = [];
  }
  return { width, height, shapes, skipped: [...skipped] };
}
