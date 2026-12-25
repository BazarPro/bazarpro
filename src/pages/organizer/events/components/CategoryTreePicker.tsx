import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '../../../../components/ui/checkbox';
import { InfoTip } from '../../../../components/ui/info-tip';
import { categoryName } from '../../../../i18n/categories';
import type { Doc } from '../../../../lib/api/types';
import { cn } from '../../../../lib/utils';
import {
  compactSelection,
  expandSelection,
  groupCategories,
} from '../../../../shared/categoryTree';

/**
 * Categories to choose: one row per main category with a checkbox for all of it; opened,
 * its sub-categories can be chosen one by one. A main category stands for all of its
 * sub-categories in `value` (compactSelection).
 */
export function CategoryTreePicker({
  idPrefix,
  label,
  info,
  categoryList,
  value,
  onChange,
}: {
  /** For the ids of the checkboxes: two pickers can be on one page */
  idPrefix: string;
  label: string;
  info?: string;
  categoryList: Doc<'categories'>[];
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const { t } = useTranslation('organizer');
  const [open, setOpen] = useState<string[]>([]);
  const labelId = `${idPrefix}-categories-label`;
  const list = categoryList.map((category) => ({ ...category, _id: String(category._id) }));
  const groups = groupCategories(list);
  const selected = expandSelection(value, list);

  const choose = (next: Set<string>) => onChange(compactSelection(next, list));
  const setAll = (ids: string[], on: boolean) => {
    const next = new Set(selected);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    choose(next);
  };
  const toggleOpen = (id: string) =>
    setOpen((current) =>
      current.includes(id) ? current.filter((other) => other !== id) : [...current, id]
    );
  const everything = groups.flatMap(({ category, children }) =>
    children.length ? children.map((child) => child._id) : [category._id]
  );
  const chosenGroups = groups.filter(({ category, children }) =>
    (children.length ? children : [category]).some((c) => selected.has(c._id))
  ).length;

  // With a single main category its own checkbox says it all
  const several = groups.length > 1;

  return (
    <div className="space-y-2" role="group" aria-labelledby={labelId}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="flex items-center gap-1">
            <p id={labelId} className="text-sm font-medium">
              {label}
            </p>
            {info && <InfoTip>{info}</InfoTip>}
          </div>
          {several && (
            <p className="mt-1 text-xs text-muted-foreground">
              {t('categories.chosenSummary', { count: chosenGroups, total: groups.length })}
            </p>
          )}
        </div>
        {several && (
          <div className="flex gap-1 text-sm">
            <button
              type="button"
              className="rounded px-2 py-1 text-primary hover:bg-muted"
              onClick={() => setAll(everything, true)}
            >
              {t('categories.selectAll')}
            </button>
            <button
              type="button"
              className="rounded px-2 py-1 text-primary hover:bg-muted"
              onClick={() => setAll(everything, false)}
            >
              {t('categories.selectNone')}
            </button>
          </div>
        )}
      </div>
      <div className="divide-y rounded-lg border">
        {groups.map(({ category, children }) => {
          const ids = children.length ? children.map((child) => child._id) : [category._id];
          const count = ids.filter((id) => selected.has(id)).length;
          const state =
            count === 0 ? false : count === ids.length ? true : ('indeterminate' as const);
          const isOpen = open.includes(category._id);
          const id = `${idPrefix}-${category._id}`;
          return (
            <div key={category._id}>
              <div className="flex items-center gap-3 px-3 py-2">
                <Checkbox
                  id={id}
                  checked={state}
                  onCheckedChange={() => setAll(ids, state !== true)}
                />
                <label htmlFor={id} className="flex-1 cursor-pointer text-sm font-medium">
                  {categoryName(category)}
                </label>
                {children.length > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleOpen(category._id)}
                    aria-expanded={isOpen}
                    aria-label={t('categories.subcategories', { name: categoryName(category) })}
                    className="flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    {count === ids.length
                      ? t('categories.chosenAll')
                      : t('categories.chosenSome', { count, total: ids.length })}
                    <ChevronRight
                      className={cn('h-4 w-4 transition-transform', isOpen && 'rotate-90')}
                    />
                  </button>
                )}
              </div>
              {isOpen && (
                <div className="grid gap-x-4 gap-y-1.5 bg-muted/30 px-3 py-3 pl-10 sm:grid-cols-2 lg:grid-cols-3">
                  {children.map((child) => {
                    const childId = `${idPrefix}-${child._id}`;
                    return (
                      <div key={child._id} className="flex items-center gap-2">
                        <Checkbox
                          id={childId}
                          checked={selected.has(child._id)}
                          onCheckedChange={(on) => setAll([child._id], on === true)}
                        />
                        <label htmlFor={childId} className="cursor-pointer text-sm">
                          {categoryName(child)}
                        </label>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
