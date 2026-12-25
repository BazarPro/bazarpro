import type { CategoryTranslations } from '../lib/api/types';
import i18n from '.';
import { collapseSubcategories } from '../shared/categoryTree';

type NamedCategory = { label: string; translations?: CategoryTranslations | undefined };

/**
 * The name of a category in the current language. For display only: the extra fields and
 * the bazaar types go by `label`, whatever the language.
 */
export function categoryName(category: NamedCategory): string {
  return (i18n.resolvedLanguage === 'en' && category.translations?.en) || category.label;
}

/** The names of the given ids; undefined until the list is there or if one is missing. */
export function categoryNames(
  ids: readonly string[] | undefined,
  categories: readonly (NamedCategory & { _id: string })[] | undefined
): string[] | undefined {
  if (!ids || !categories) return undefined;
  const found = ids.map((id) => categories.find((category) => category._id === id));
  return found.every((category) => category !== undefined)
    ? found.map((category) => categoryName(category as NamedCategory))
    : undefined;
}

/**
 * The names of the categories a bazaar allows, shortened: a main category chosen with all
 * its sub-categories stands for them.
 */
export function eventCategoryNames(
  ids: readonly string[] | undefined,
  categories: readonly (NamedCategory & { _id: string; parentCategory?: string })[] | undefined
): string[] | undefined {
  if (!ids || !categories) return undefined;
  return categoryNames(collapseSubcategories(ids, categories), categories);
}

/** The limits per category (#426) in words: "3 × Schuhe, 5 × Jacken"; undefined without any. */
export function categoryLimitText(
  limits: Record<string, number> | undefined,
  categories: readonly (NamedCategory & { _id: string })[] | undefined
): string | undefined {
  const parts = (categories ?? [])
    .filter((category) => (limits?.[category._id] ?? 0) > 0)
    .map((category) => `${limits![category._id]} × ${categoryName(category)}`);
  return parts.length > 0 ? parts.join(', ') : undefined;
}
