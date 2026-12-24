/** A table the organizer picks for an import: CSV or Excel, told apart by its content. */
import { csvRows, decodeCsv, type CsvTable } from './csvImport';

/** What the file dialog offers */
export const TABLE_FILES =
  '.xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** An .xls of Excel before 2007, or a workbook with a password: neither can be read here. */
export class OldExcelError extends Error {}

/** The bytes of the file; FileReader also works where File.arrayBuffer is missing */
function readBytes(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Header and rows of a sheet. Exports often start with a title or a date above the table:
 * the header is the first row with as many columns as most of the others have.
 */
export function tableFromRows(rows: string[][]): CsvTable {
  const numbered = rows
    .map((row, index) => ({ row, line: index + 1 }))
    .filter(({ row }) => row.some((value) => value.trim()));
  const filled = numbered.map(({ row }) => row);
  const width = (row: string[]) => row.filter((value) => value.trim()).length;
  const usual = filled.map(width).sort((a, b) => a - b)[Math.floor(filled.length / 2)] ?? 0;
  const header = Math.max(
    filled.findIndex((row) => width(row) >= Math.min(usual, 2)),
    0
  );
  return {
    header: (filled[header] ?? []).map((name) => name.trim()),
    rows: filled.slice(header + 1),
    lines: numbered.slice(header + 1).map(({ line }) => line),
  };
}

export async function readTableFile(file: File): Promise<CsvTable> {
  const bytes = await readBytes(file);
  const start = new Uint8Array(bytes.slice(0, 4));
  const startsWith = (...signature: number[]) => signature.every((byte, i) => start[i] === byte);
  if (startsWith(0xd0, 0xcf, 0x11, 0xe0)) throw new OldExcelError('old workbook');
  if (startsWith(0x50, 0x4b)) {
    const { readXlsx } = await import('./xlsx');
    return tableFromRows(readXlsx(bytes));
  }
  return tableFromRows(csvRows(decodeCsv(bytes)));
}
