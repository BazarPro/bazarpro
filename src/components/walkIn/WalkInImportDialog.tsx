import { formatItemPrice } from '../../lib/productDisplay';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation, useQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { categoryName } from '../../i18n/categories';
import { CONDITION_OPTIONS } from '../../constants/records';
import { PRODUCT_CONDITIONS, type ProductContitions } from '../../shared/constants';
import { getUserFacingErrorMessage } from '../../lib/errors';
import {
  buildImportRows,
  type CsvTable,
  guessTargets,
  IMPORT_TARGETS,
  type ImportProblem,
  type ImportTarget,
  MAX_IMPORT_ITEMS,
} from '../../lib/csvImport';
import { OldExcelError, readTableFile } from '../../lib/tableFile';
import { ColumnMapping } from '../import/ColumnMapping';
import { ImportProblems } from '../import/ImportProblems';
import { TableFileButton } from '../import/TableFileButton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { CategoryPicker } from '../products/CategoryPicker';
import { ConditionPicker } from '../products/ConditionPicker';
import { isCategoryAllowed } from '../../shared/categoryTree';

/** Items in the preview table */
const MAX_PREVIEW = 50;

/**
 * Organizer imports the items of a walk-in seller from a CSV or Excel file, e.g. the stock list
 * of a shop (#241): columns are mapped freely, category and condition can be set for
 * the whole file. Rows that cannot become items are listed and skipped.
 */
export function WalkInImportDialog({
  eventId,
  sellerId,
  sellerName,
  open,
  onOpenChange,
}: {
  eventId: Id<'events'>;
  sellerId: Id<'users'>;
  sellerName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('organizer');
  const categories = useQuery(api.categories.getAllCategories);
  // Only categories the bazaar takes, as in the form of a single item
  const event = useQuery(api.events.getEvent, open ? { id: eventId } : 'skip');
  const importProducts = useMutation(api.walkInSellers.importWalkInProducts);
  const [table, setTable] = useState<CsvTable | null>(null);
  const [targets, setTargets] = useState<ImportTarget[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [condition, setCondition] = useState<ProductContitions>('new');
  const [fileName, setFileName] = useState('');
  const [readError, setReadError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const reset = () => {
    setTable(null);
    setTargets([]);
    setFileName('');
    setReadError(null);
  };

  const onFile = async (file: File | undefined) => {
    reset();
    if (!file) return;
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
    if (!table || !categories) return [];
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

  const items = rows.flatMap((row) => (row.item ? [row.item] : []));
  const problems = rows.flatMap((row) => (row.problem ? [row] : []));
  const tooMany = items.length > MAX_IMPORT_ITEMS;
  const categoryById = new Map(categories?.map((c) => [c._id, c]));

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

  const onImport = async () => {
    setImporting(true);
    try {
      const count = await importProducts({
        eventId,
        sellerId,
        items: items.map((item) => ({
          ...item,
          productCategory: item.productCategory as Id<'categories'>,
        })),
      });
      toast.success(t('walkIn.import.done', { count }));
      onOpenChange(false);
      reset();
    } catch (error) {
      toast.error(t('walkIn.import.failed'), {
        description: getUserFacingErrorMessage(error),
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('walkIn.import.title', { name: sellerName })}</DialogTitle>
          <DialogDescription>{t('walkIn.import.text')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="walk-in-import-file">{t('walkIn.import.file')}</Label>
          <TableFileButton
            id="walk-in-import-file"
            fileName={fileName}
            onFile={(file) => {
              // After the reset in onFile, so the name stays
              void onFile(file);
              setFileName(file?.name ?? '');
            }}
          />
          {readError && <p className="text-sm text-destructive">{readError}</p>}
        </div>

        {table && (
          <>
            <section className="space-y-2">
              <h3 className="text-sm font-medium">{t('walkIn.import.columns')}</h3>
              <ColumnMapping
                table={table}
                targets={targets}
                options={IMPORT_TARGETS.map((value) => ({
                  value,
                  label: t(`walkIn.import.targets.${value}`),
                }))}
                onChange={setTarget}
              />
            </section>

            <section className="space-y-2">
              <h3 className="text-sm font-medium">{t('walkIn.import.defaults')}</h3>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="walk-in-import-category">
                    {t('walkIn.import.defaultCategory')}
                  </Label>
                  {categoryId && (
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-xs"
                      onClick={() => setCategoryId('')}
                    >
                      {t('walkIn.import.clearCategory')}
                    </Button>
                  )}
                </div>
                <CategoryPicker
                  id="walk-in-import-category"
                  categories={categories ?? []}
                  value={categoryId || undefined}
                  isAllowed={(id) => isCategoryAllowed(id, event?.categories, categories)}
                  placeholder={t('walkIn.import.choose')}
                  onChange={setCategoryId}
                />
              </div>
              <fieldset className="space-y-2">
                <legend className="mb-2 text-sm font-medium leading-none">
                  {t('walkIn.import.defaultCondition')}
                </legend>
                <ConditionPicker
                  value={condition}
                  label={t('walkIn.import.defaultCondition')}
                  onChange={setCondition}
                />
              </fieldset>
            </section>

            <section className="space-y-2">
              <p className="text-sm font-medium">
                {t('walkIn.import.ready', { count: items.length })}
              </p>
              <ImportProblems
                problems={problems.map((row) => ({
                  line: row.line,
                  text: describe(row.problem!),
                }))}
              />
              {tooMany && (
                <p className="text-sm text-destructive">
                  {t('walkIn.import.tooMany', { max: MAX_IMPORT_ITEMS })}
                </p>
              )}
              {items.length > 0 && (
                <div className="max-h-64 overflow-auto rounded-md border">
                  <table className="w-full text-sm">
                    <caption className="sr-only">{t('walkIn.import.preview')}</caption>
                    <thead className="sticky top-0 bg-muted text-left">
                      <tr>
                        <th className="px-3 py-2 font-medium">
                          {t('walkIn.import.targets.title')}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {t('walkIn.import.targets.category')}
                        </th>
                        <th className="px-3 py-2 font-medium">{t('walkIn.import.targets.size')}</th>
                        <th className="px-3 py-2 text-right font-medium">
                          {t('walkIn.import.targets.price')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.slice(0, MAX_PREVIEW).map((item, i) => {
                        const category = categoryById.get(item.productCategory as Id<'categories'>);
                        return (
                          <tr key={i} className="border-t">
                            <td className="px-3 py-1.5">{item.title}</td>
                            <td className="px-3 py-1.5">
                              {category ? categoryName(category) : ''}
                            </td>
                            <td className="px-3 py-1.5">{item.attributes?.size ?? ''}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums">
                              {formatItemPrice(item.price)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}

        <DialogFooter>
          <Button
            disabled={!table || items.length === 0 || tooMany || importing}
            onClick={() => void onImport()}
          >
            {importing
              ? t('walkIn.import.importing')
              : t('walkIn.import.submit', { count: items.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
