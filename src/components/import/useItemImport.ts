import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CONDITION_OPTIONS } from '../../constants/records';
import {
  buildImportRows,
  guessTargets,
  missingColumns,
  type CsvTable,
  type ImportProblem,
  type ImportTarget,
} from '../../lib/csvImport';
import type { Doc } from '../../lib/api/types';
import { OldExcelError, readTableFile } from '../../lib/tableFile';
import { PRODUCT_CONDITIONS, type ProductContitions } from '../../shared/constants';

/**
 * A file with items on its way to becoming items: read, its columns mapped, category and
 * condition for rows without their own. Shared by the import of a walk-in seller's items
 * (#241) and of the own ones (#417).
 */
export function useItemImport(
  categories: Doc<'categories'>[] | undefined,
  usualCondition: ProductContitions
) {
  const { t } = useTranslation('organizer');
  const [table, setTable] = useState<CsvTable | null>(null);
  const [targets, setTargets] = useState<ImportTarget[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [condition, setCondition] = useState<ProductContitions>(usualCondition);
  const [fileName, setFileName] = useState('');
  const [readError, setReadError] = useState<string | null>(null);

  const reset = () => {
    setTable(null);
    setTargets([]);
    setFileName('');
    setReadError(null);
  };

  const onFile = async (file: File | undefined) => {
    reset();
    if (!file) return;
    setFileName(file.name);
    try {
      const parsed = await readTableFile(file);
      if (parsed.rows.length === 0) {
        setReadError(t('walkIn.import.noRows'));
        return;
      }
      setTable(parsed);
      setTargets(guessTargets(parsed.header));
    } catch (error) {
      setReadError(
        t(error instanceof OldExcelError ? 'walkIn.import.oldExcel' : 'walkIn.import.readFailed')
      );
    }
  };

  const rows = useMemo(() => {
    // Without a title or price column every single row would complain about it
    if (!table || !categories || missingColumns(targets).length > 0) return [];
    const titles = Object.fromEntries(
      PRODUCT_CONDITIONS.map((c) => [c, CONDITION_OPTIONS[c].title])
    ) as Record<ProductContitions, string>;
    return buildImportRows(
      table,
      targets,
      { categoryId: categoryId || undefined, condition },
      categories,
      titles
    );
  }, [table, targets, categoryId, condition, categories]);

  const describe = (problem: ImportProblem) =>
    t(`walkIn.import.problems.${problem.code}`, problem as Record<string, unknown>);

  const setTarget = (column: number, target: ImportTarget) => {
    setTargets((current) =>
      current.map((old, i) => {
        if (i === column) return target;
        // Every meaning except the description belongs to one column only
        return old === target && target !== 'description' && target !== 'ignore' ? 'ignore' : old;
      })
    );
  };

  return {
    table,
    targets,
    setTarget,
    categoryId,
    setCategoryId,
    condition,
    setCondition,
    fileName,
    readError,
    onFile,
    reset,
    /** Required columns the file lacks; there are no rows before they are chosen */
    missing: table ? missingColumns(targets) : [],
    /** Rows that become items, with their line in the file */
    ready: rows.flatMap((row) => (row.item ? [{ line: row.line, item: row.item }] : [])),
    /** Rows that cannot, each with the reason */
    problems: rows.flatMap((row) =>
      row.problem ? [{ line: row.line, text: describe(row.problem) }] : []
    ),
  };
}

export type ItemImport = ReturnType<typeof useItemImport>;
