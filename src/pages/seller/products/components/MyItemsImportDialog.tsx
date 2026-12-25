import { useRef, useState } from 'react';
import { FileDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ImportProblems } from '../../../../components/import/ImportProblems';
import { ItemImportFields } from '../../../../components/import/ItemImportFields';
import { useItemImport } from '../../../../components/import/useItemImport';
import { Button } from '../../../../components/ui/button';
import { Checkbox } from '../../../../components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog';
import { Notice } from '../../../../components/ui/notice';
import { categoryName } from '../../../../i18n/categories';
import { api } from '../../../../lib/api/functions';
import { useMutation, useQuery } from '../../../../lib/api/react';
import type { Id } from '../../../../lib/api/types';
import { MAX_OWN_IMPORT_ITEMS, repeatedLines, type CsvTable } from '../../../../lib/csvImport';
import { getUserFacingErrorMessage } from '../../../../lib/errors';
import { downloadItemSample } from '../../../../lib/itemSample';
import { formatItemPrice } from '../../../../lib/productDisplay';

/**
 * Sellers bring their own list from a CSV or Excel file into "Meine Artikel" (#417). Only the
 * ticked rows become items, and only in the own stock: a bazaar is chosen afterwards.
 */
export function MyItemsImportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation(['seller', 'organizer', 'product']);
  const categories = useQuery(api.categories.getAllCategories);
  const importProducts = useMutation(api.products.importMyProducts);
  const source = useItemImport(categories, 'good');
  // Lines ticked off, of the file they belong to
  const [left, setLeft] = useState<{ table: CsvTable | null; lines: number[] }>({
    table: null,
    lines: [],
  });
  const [importing, setImporting] = useState(false);
  // The same rows sent again, e.g. after a lost answer, are the same request
  const request = useRef<{ id: string; content: string } | null>(null);

  const leftOut = new Set(left.table === source.table ? left.lines : []);
  const setLeftOut = (lines: number[]) => setLeft({ table: source.table, lines });
  const chosen = source.ready.filter(({ line }) => !leftOut.has(line));
  const repeated = repeatedLines(source.ready);
  const repeatedChosen = chosen.filter(({ line }) => repeated.has(line)).length;
  const tooMany = chosen.length > MAX_OWN_IMPORT_ITEMS;
  const categoryById = new Map(categories?.map((c) => [c._id as string, c]));

  const close = () => {
    source.reset();
    onOpenChange(false);
  };

  const onImport = async () => {
    setImporting(true);
    const items = chosen.map(({ item }) => ({
      ...item,
      productCategory: item.productCategory as Id<'categories'>,
    }));
    const content = JSON.stringify(items);
    if (request.current?.content !== content) {
      request.current = { id: crypto.randomUUID(), content };
    }
    try {
      const count = await importProducts({ requestId: request.current.id, items });
      request.current = null;
      toast.success(t('myImport.done', { count }), { description: t('myImport.next') });
      close();
    } catch (error) {
      toast.error(t('organizer:walkIn.import.failed'), {
        description: getUserFacingErrorMessage(error),
      });
    } finally {
      setImporting(false);
    }
  };

  const allChosen = chosen.length === source.ready.length;
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('myImport.title')}</DialogTitle>
          <DialogDescription>{t('myImport.text')}</DialogDescription>
        </DialogHeader>

        <ItemImportFields idPrefix="my-import" source={source} categories={categories} />
        {!source.table && (
          <div className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
            {t('myImport.sampleHint')}
            <Button
              variant="link"
              className="h-auto gap-1.5 p-0 has-[>svg]:px-0"
              disabled={!categories}
              onClick={() =>
                void downloadItemSample(categories ?? []).catch((error: unknown) =>
                  toast.error(getUserFacingErrorMessage(error))
                )
              }
            >
              <FileDown className="size-4" aria-hidden />
              {t('myImport.sampleButton')}
            </Button>
          </div>
        )}

        {source.table && (
          <section className="space-y-2">
            <ImportProblems problems={source.problems} />
            {repeatedChosen > 0 && (
              <Notice
                variant="warning"
                title={t('myImport.duplicates', { count: repeatedChosen })}
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setLeftOut([...new Set([...leftOut, ...repeated.keys()])])}
                  >
                    {t('myImport.duplicatesOff')}
                  </Button>
                }
              >
                {t('myImport.duplicatesText')}
              </Notice>
            )}
            {source.ready.length > 0 && (
              <>
                <h3 className="text-sm font-medium">{t('organizer:walkIn.import.preview')}</h3>
                <div className="max-h-72 overflow-auto rounded-md border">
                  <table className="w-full text-sm">
                    <caption className="sr-only">{t('organizer:walkIn.import.preview')}</caption>
                    <thead className="sticky top-0 z-10 bg-muted text-left">
                      <tr>
                        <th className="w-10 px-3 py-2">
                          <Checkbox
                            className="align-middle"
                            aria-label={t('myImport.all')}
                            checked={
                              allChosen ? true : chosen.length === 0 ? false : 'indeterminate'
                            }
                            onCheckedChange={() =>
                              setLeftOut(allChosen ? source.ready.map(({ line }) => line) : [])
                            }
                          />
                        </th>
                        <th className="py-2 pr-3 font-medium">{t('myImport.item')}</th>
                        <th className="hidden whitespace-nowrap px-3 py-2 font-medium sm:table-cell">
                          {t('organizer:walkIn.import.targets.category')}
                        </th>
                        <th className="hidden whitespace-nowrap px-3 py-2 font-medium sm:table-cell">
                          {t('organizer:walkIn.import.targets.size')}
                        </th>
                        <th className="px-3 py-2 text-right font-medium">{t('myImport.price')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {source.ready.slice(0, MAX_OWN_IMPORT_ITEMS).map(({ line, item }) => {
                        const category = categoryById.get(item.productCategory);
                        const name = category ? categoryName(category) : '';
                        const size = item.attributes?.size;
                        const id = `my-import-${line}`;
                        return (
                          <tr key={line} className="border-t">
                            <td className="px-3 py-2">
                              <Checkbox
                                id={id}
                                className="align-middle"
                                checked={!leftOut.has(line)}
                                onCheckedChange={(on) =>
                                  setLeftOut(
                                    on === true
                                      ? [...leftOut].filter((other) => other !== line)
                                      : [...leftOut, line]
                                  )
                                }
                              />
                            </td>
                            <td className="py-2 pr-3">
                              <label htmlFor={id} className="cursor-pointer break-words">
                                {item.title}
                              </label>
                              <span className="block text-xs text-muted-foreground sm:hidden">
                                {[name, size].filter(Boolean).join(' · ')}
                              </span>
                              {repeated.has(line) && (
                                <span className="block text-xs text-warning-soft-foreground">
                                  {t('myImport.sameAs', { line: repeated.get(line) })}
                                </span>
                              )}
                            </td>
                            <td className="hidden px-3 py-2 sm:table-cell">{name}</td>
                            <td className="hidden px-3 py-2 sm:table-cell">{size ?? ''}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                              {item.price === 0
                                ? t('price.free', { ns: 'product' })
                                : formatItemPrice(item.price)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            {tooMany && (
              <p className="text-sm text-destructive">
                {t('organizer:walkIn.import.tooMany', { max: MAX_OWN_IMPORT_ITEMS })}
              </p>
            )}
          </section>
        )}

        {source.table && (
          <DialogFooter>
            <Button variant="outline" onClick={close}>
              {t('actions.cancel', { ns: 'common' })}
            </Button>
            <Button
              loading={importing}
              disabled={chosen.length === 0 || tooMany || importing}
              onClick={() => void onImport()}
            >
              {t('organizer:walkIn.import.submit', { count: chosen.length })}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
