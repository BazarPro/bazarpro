import { useEffect, useId, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { get, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FieldError } from '../../../../components/ui/field-error';
import { InfoTip } from '../../../../components/ui/info-tip';
import { Input } from '../../../../components/ui/input';
import { categoryName } from '../../../../i18n/categories';
import { api } from '../../../../lib/api/functions';
import { useQuery } from '../../../../lib/api/react';
import type { Doc } from '../../../../lib/api/types';
import type { FeeLock } from '../../../../lib/sellerFees';
import { cn } from '../../../../lib/utils';
import { chosenTree, groupCategories } from '../../../../shared/categoryTree';

const FIELD = 'features.maxItemsPerCategory';
type Limits = Record<string, number | undefined> | undefined;

/**
 * Highest number of items per seller for single categories (#426): the category tree with a
 * number per row, folded as few bazaars need it. Only categories the bazaar accepts.
 */
export function CategoryLimits({ feeLock }: { feeLock?: FeeLock }) {
  const { t } = useTranslation('organizer');
  const { watch, formState } = useFormContext();
  const categoryList = useQuery(api.categories.getAllCategories);
  const accepted = (watch('categories') as string[] | undefined) ?? [];
  const limits = watch(FIELD) as Limits;
  const [open, setOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<string[]>([]);
  const id = useId();
  const errors = get(formState.errors, FIELD) as Record<string, unknown> | undefined;
  const invalid = !!errors;
  // A check must not stop at a field nobody sees
  useEffect(() => {
    if (invalid) setOpen(true);
  }, [invalid]);

  const has = (categoryId: string) => {
    const value = limits?.[categoryId];
    return value !== undefined && !Number.isNaN(value);
  };
  // Sellers registered without a limit: a new one would take places from them
  const before = get(formState.defaultValues, FIELD) as Limits;
  const mayHave = (category: Doc<'categories'>) =>
    !feeLock || (before?.[category._id] !== undefined && !Number.isNaN(before[category._id]));
  const shown = chosenTree(accepted, categoryList ?? []) as Doc<'categories'>[];
  const groups = groupCategories(shown)
    .map(({ category, children }) => ({ category, children: children.filter(mayHave) }))
    .filter(({ category, children }) => mayHave(category) || children.length > 0);
  const count = shown.filter((category) => has(category._id)).length;

  return (
    <div className="rounded-lg border">
      <div className="flex items-center gap-1 pr-3">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronDown
            aria-hidden
            className={cn(
              'size-4 shrink-0 text-muted-foreground transition-transform',
              !open && '-rotate-90'
            )}
          />
          <span className="min-w-0 flex-1">{t('categoryLimits.title')}</span>
          {count > 0 && (
            <span className="shrink-0 text-xs font-normal text-muted-foreground">
              {t('categoryLimits.count', { count })}
            </span>
          )}
        </button>
        <InfoTip>
          {t('categoryLimits.hint')}{' '}
          {feeLock ? t('features.maxItemsLocked') : t('features.maxItemsLater')}
        </InfoTip>
      </div>
      <div id={id} hidden={!open}>
        {open && (
          <div className="divide-y border-t">
            {groups.length === 0 && categoryList && (
              <p className="px-3 py-3 text-sm text-muted-foreground">
                {t('categoryLimits.locked')}
              </p>
            )}
            {groups.map(({ category, children }) => {
              // Opened by hand, or for what is set or wrong below
              const showsMore =
                openGroups.includes(category._id) ||
                children.some((child) => !!errors?.[child._id]);
              const set = children.filter((child) => has(child._id)).length;
              return (
                <div key={category._id}>
                  <LimitRow category={category} fixed={!mayHave(category)}>
                    {children.length > 0 && (
                      <button
                        type="button"
                        aria-expanded={showsMore}
                        aria-label={t('categoryLimits.openSub', {
                          category: categoryName(category),
                        })}
                        onClick={() =>
                          setOpenGroups((current) =>
                            current.includes(category._id)
                              ? current.filter((other) => other !== category._id)
                              : [...current, category._id]
                          )
                        }
                        className="flex shrink-0 items-center gap-1 rounded px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <span className="max-sm:sr-only">
                          {set > 0
                            ? t('categoryLimits.count', { count: set })
                            : t('categoryLimits.sub')}
                        </span>
                        <ChevronRight
                          aria-hidden
                          className={cn('size-4 transition-transform', showsMore && 'rotate-90')}
                        />
                      </button>
                    )}
                  </LimitRow>
                  {showsMore && (
                    <div className="bg-muted/30 pl-4">
                      {children.map((child) => (
                        <LimitRow key={child._id} category={child} sub />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function LimitRow({
  category,
  sub = false,
  fixed = false,
  children,
}: {
  category: Doc<'categories'>;
  sub?: boolean;
  /** Only there for the sub-categories below */
  fixed?: boolean;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation('organizer');
  const { register, formState } = useFormContext();
  const name = `${FIELD}.${category._id}`;
  const error = get(formState.errors, name) as { message?: string } | undefined;
  const id = `limit-${category._id}`;
  return (
    <div className="px-3 py-1.5">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className={cn('min-w-0 flex-1 text-sm', !sub && 'font-medium')}>
          {categoryName(category)}
        </label>
        {children}
        {!fixed && (
          <Input
            id={id}
            type="number"
            inputMode="numeric"
            min={1}
            className="h-9 w-28 shrink-0 sm:w-32"
            placeholder={t('features.unlimited')}
            aria-label={t('categoryLimits.field', { category: categoryName(category) })}
            aria-invalid={!!error}
            aria-describedby={error ? `${id}-error` : undefined}
            {...register(name, { valueAsNumber: true })}
          />
        )}
      </div>
      {error?.message && <FieldError id={`${id}-error`}>{error.message}</FieldError>}
    </div>
  );
}
