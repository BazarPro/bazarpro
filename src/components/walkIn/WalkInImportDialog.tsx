import { formatItemPrice } from '../../lib/productDisplay';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation, useQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { categoryName } from '../../i18n/categories';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { MAX_IMPORT_ITEMS } from '../../lib/csvImport';
import { ImportProblems } from '../import/ImportProblems';
import { ItemImportFields } from '../import/ItemImportFields';
import { useItemImport } from '../import/useItemImport';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Button } from '../ui/button';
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
  const source = useItemImport(categories, 'new');
  const [importing, setImporting] = useState(false);

  const items = source.ready.map(({ item }) => item);
  const tooMany = items.length > MAX_IMPORT_ITEMS;
  const categoryById = new Map(categories?.map((c) => [c._id, c]));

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
      source.reset();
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
        if (!next) source.reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('walkIn.import.title', { name: sellerName })}</DialogTitle>
          <DialogDescription>{t('walkIn.import.text')}</DialogDescription>
        </DialogHeader>

        <ItemImportFields
          idPrefix="walk-in-import"
          source={source}
          categories={categories}
          isAllowed={(id) => isCategoryAllowed(id, event?.categories, categories)}
        />

        {source.table && (
          <section className="space-y-2">
            <p className="text-sm font-medium">
              {t('walkIn.import.ready', { count: items.length })}
            </p>
            <ImportProblems problems={source.problems} />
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
                      <th className="px-3 py-2 font-medium">{t('walkIn.import.targets.title')}</th>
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
                          <td className="px-3 py-1.5">{category ? categoryName(category) : ''}</td>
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
        )}

        <DialogFooter>
          <Button
            disabled={!source.table || items.length === 0 || tooMany || importing}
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
