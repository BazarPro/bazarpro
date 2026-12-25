import { useTranslation } from 'react-i18next';
import type { Doc } from '../../lib/api/types';
import { IMPORT_TARGETS } from '../../lib/csvImport';
import { CategoryPicker } from '../products/CategoryPicker';
import { ConditionPicker } from '../products/ConditionPicker';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Notice } from '../ui/notice';
import { ColumnMapping } from './ColumnMapping';
import { TableFileButton } from './TableFileButton';
import type { ItemImport } from './useItemImport';

/** The file of an item import; once it is read what its columns mean and what rows lack. */
export function ItemImportFields({
  idPrefix,
  source,
  categories,
  isAllowed,
}: {
  idPrefix: string;
  source: ItemImport;
  categories: Doc<'categories'>[] | undefined;
  /** Leaves out categories the bazaar does not take */
  isAllowed?: (categoryId: string) => boolean;
}) {
  const { t } = useTranslation('organizer');
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-file`}>{t('walkIn.import.file')}</Label>
        <TableFileButton
          id={`${idPrefix}-file`}
          fileName={source.fileName}
          onFile={(file) => void source.onFile(file)}
        />
        {source.readError && (
          <p role="alert" className="text-sm text-destructive">
            {source.readError}
          </p>
        )}
      </div>

      {source.table && (
        <>
          <section className="space-y-2">
            <h3 className="text-sm font-medium">{t('walkIn.import.columns')}</h3>
            <ColumnMapping
              table={source.table}
              targets={source.targets}
              options={IMPORT_TARGETS.map((value) => ({
                value,
                label: t(`walkIn.import.targets.${value}`),
              }))}
              onChange={source.setTarget}
            />
            {source.missing.length > 0 && (
              <Notice variant="destructive">
                {source.table.header.length < 2
                  ? t('walkIn.import.missing.single')
                  : t('walkIn.import.missing.text', {
                      columns: source.missing
                        .map((column) => t(`walkIn.import.missing.${column}`))
                        .join(', '),
                    })}
              </Notice>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-medium">{t('walkIn.import.defaults')}</h3>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={`${idPrefix}-category`}>{t('walkIn.import.defaultCategory')}</Label>
                {source.categoryId && (
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-xs"
                    onClick={() => source.setCategoryId('')}
                  >
                    {t('walkIn.import.clearCategory')}
                  </Button>
                )}
              </div>
              <CategoryPicker
                id={`${idPrefix}-category`}
                categories={categories ?? []}
                value={source.categoryId || undefined}
                isAllowed={isAllowed}
                placeholder={t('walkIn.import.choose')}
                onChange={source.setCategoryId}
              />
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium leading-none">
                {t('walkIn.import.defaultCondition')}
              </legend>
              <ConditionPicker
                value={source.condition}
                label={t('walkIn.import.defaultCondition')}
                onChange={source.setCondition}
              />
            </fieldset>
          </section>
        </>
      )}
    </>
  );
}
