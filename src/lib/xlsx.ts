/**
 * The first filled sheet of an Excel workbook (.xlsx) as text: what an import needs, without
 * a spreadsheet library. Loaded only when somebody picks such a file.
 */
import { unzipSync, strFromU8 } from 'fflate';

/** Unpacked size per part: a list of sellers is far smaller, a zip bomb far bigger */
const MAX_PART_BYTES = 40_000_000;
const MAX_COLUMNS = 200;
const MAX_ROWS = 20_000;

const parse = (xml: string) => {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) throw new Error('broken workbook');
  return doc;
};

/** By local name: some programs write the elements with a prefix ("x:row") */
const all = (node: Document | Element, name: string) => [...node.getElementsByTagNameNS('*', name)];

/** Text with its formatting left out, and without the reading aids of Japanese */
const textOf = (node: Element) =>
  all(node, 't')
    .filter((part) => part.parentElement?.localName !== 'rPh')
    .map((part) => part.textContent ?? '')
    .join('');

/** "C7" → 2; undefined without a reference */
function columnOf(reference: string | null): number | undefined {
  const letters = reference?.match(/^[A-Z]+/i)?.[0].toUpperCase();
  if (!letters) return undefined;
  return [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

/** "17", not "17.0" or "1.7E1" */
function plainNumber(value: string): string {
  const number = Number(value);
  return value !== '' && Number.isFinite(number) ? String(number) : value;
}

function cellText(cell: Element, shared: string[]): string {
  const type = cell.getAttribute('t');
  if (type === 'inlineStr') return textOf(cell);
  const value = all(cell, 'v')[0]?.textContent ?? '';
  if (type === 's') return shared[Number(value)] ?? '';
  if (type === 'e') return '';
  return type === null || type === 'n' ? plainNumber(value) : value;
}

/** The parts of the workbook that hold its sheets, in the order of the tabs. */
function sheetPaths(files: Record<string, Uint8Array>): string[] {
  const workbook = files['xl/workbook.xml'];
  const relations = files['xl/_rels/workbook.xml.rels'];
  const found = Object.keys(files).filter((path) => path.startsWith('xl/worksheets/'));
  if (!workbook || !relations) return found.sort();
  const targets = new Map(
    all(parse(strFromU8(relations)), 'Relationship').map((relation) => {
      const target = relation.getAttribute('Target') ?? '';
      return [
        relation.getAttribute('Id'),
        target.startsWith('/') ? target.slice(1) : `xl/${target}`,
      ];
    })
  );
  return all(parse(strFromU8(workbook)), 'sheet')
    .filter((sheet) => !/hidden/i.test(sheet.getAttribute('state') ?? ''))
    .flatMap((sheet) => {
      const id = [...sheet.attributes].find((attribute) => attribute.localName === 'id')?.value;
      const path = targets.get(id ?? null);
      return path && files[path] ? [path] : [];
    });
}

export function readXlsx(bytes: ArrayBuffer): string[][] {
  const files = unzipSync(new Uint8Array(bytes), {
    filter: (file) => {
      if (!/^xl\/(workbook\.xml|_rels\/|sharedStrings\.xml|worksheets\/[^/]+\.xml)/.test(file.name))
        return false;
      if (file.originalSize > MAX_PART_BYTES) throw new Error('workbook too large');
      return true;
    },
  });
  const strings = files['xl/sharedStrings.xml'];
  const shared = strings ? all(parse(strFromU8(strings)), 'si').map(textOf) : [];
  for (const path of sheetPaths(files)) {
    const rows: string[][] = [];
    for (const row of all(parse(strFromU8(files[path])), 'row').slice(0, MAX_ROWS)) {
      // Empty rows may be missing in the file; they count for the place of the others
      const place = Math.min(Number(row.getAttribute('r')) || 0, MAX_ROWS);
      while (rows.length < place - 1) rows.push([]);
      const cells: string[] = [];
      for (const cell of all(row, 'c')) {
        const column = columnOf(cell.getAttribute('r')) ?? cells.length;
        if (column >= MAX_COLUMNS) continue;
        while (cells.length < column) cells.push('');
        cells[column] = cellText(cell, shared);
      }
      rows.push(cells);
    }
    if (rows.some((row) => row.some((value) => value.trim()))) return rows;
  }
  return [];
}
