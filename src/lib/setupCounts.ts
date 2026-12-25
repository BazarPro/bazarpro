/** Items per category and size, to plan tables and clothes rails (#424). */
import { getCategoryFields } from '../shared/categoryFields';
import { groupCategories, withSubcategories } from '../shared/categoryTree';
import type { Doc, SetupCount } from './api/types';

/** What counts: every registered item, or only what was really handed in */
export const SETUP_MODES = ['registered', 'accepted'] as const;
export type SetupMode = (typeof SETUP_MODES)[number];

/** "104 ", "xl" and "XL" are the same size on the rail. */
export const sizeKey = (size: string | undefined) =>
  (size ?? '').trim().replace(/\s+/g, ' ').toUpperCase();

const LETTERS = ['XXXS', 'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '4XL', '5XL', '6XL'];
const SAME_LETTERS: Record<string, string> = {
  '3XS': 'XXXS',
  '2XS': 'XXS',
  '2XL': 'XXL',
  '3XL': 'XXXL',
};

/** Numbers first ("92" before "104", "38,5" after "38"), then XS to XXL, then the rest. */
export function compareSizes(a: string, b: string): number {
  const rank = (size: string): [number, number] => {
    const key = sizeKey(size);
    const first = key.split(/[/\- ]/)[0];
    const letter = LETTERS.indexOf(SAME_LETTERS[first] ?? first);
    if (letter >= 0) return [1, letter];
    const number = /^\d+([.,]\d+)?/.exec(key);
    return number ? [0, Number(number[0].replace(',', '.'))] : [2, 0];
  };
  const [groupA, valueA] = rank(a);
  const [groupB, valueB] = rank(b);
  return groupA - groupB || valueA - valueB || a.localeCompare(b, 'de', { numeric: true });
}

export interface SetupCategory {
  category: Doc<'categories'>;
  total: number;
  /** Sorted; only those with items */
  sizes: { size: string; count: number }[];
  /** Items whose category asks for a size but that have none */
  withoutSize: number;
  children: SetupCategory[];
}

/**
 * The counts as a tree: main categories with the sum of all below them, sizes at the
 * categories the items are in. Categories without items are left out.
 */
export function setupPlan(
  counts: readonly SetupCount[],
  mode: SetupMode,
  categories: readonly Doc<'categories'>[]
): { categories: SetupCategory[]; total: number } {
  const row = (category: Doc<'categories'>, children: SetupCategory[]): SetupCategory => {
    const sizes = new Map<string, number>();
    let without = 0;
    for (const entry of counts) {
      if (entry.categoryId !== category._id || entry[mode] === 0) continue;
      const size = sizeKey(entry.size);
      if (size) sizes.set(size, (sizes.get(size) ?? 0) + entry[mode]);
      else without += entry[mode];
    }
    const own = [...sizes.values()].reduce((sum, count) => sum + count, without);
    const asksForSize =
      sizes.size > 0 ||
      getCategoryFields(category._id, categories).some((field) => field.key === 'size');
    return {
      category,
      total: children.reduce((sum, child) => sum + child.total, own),
      sizes: [...sizes]
        .map(([size, count]) => ({ size, count }))
        .sort((a, b) => compareSizes(a.size, b.size)),
      withoutSize: asksForSize ? without : 0,
      children,
    };
  };
  const plan = groupCategories(categories)
    .map(({ category, children }) =>
      row(
        category,
        children.map((child) => row(child, [])).filter((child) => child.total > 0)
      )
    )
    .filter((category) => category.total > 0);
  return { categories: plan, total: plan.reduce((sum, category) => sum + category.total, 0) };
}

/** Which items one number of the plan stands for; in the address of the item list. */
export interface SetupFilter {
  mode: SetupMode;
  categoryId?: string;
  /** Empty: items without a size; missing: any size */
  size?: string;
}

export const SETUP_PARAMS = ['count', 'category', 'size'] as const;

export function setupFilterParams({ mode, categoryId, size }: SetupFilter): string {
  const params = new URLSearchParams({ count: mode });
  if (categoryId) params.set('category', categoryId);
  if (size !== undefined) params.set('size', size);
  return params.toString();
}

export function readSetupFilter(params: URLSearchParams): SetupFilter | null {
  const mode = SETUP_MODES.find((candidate) => candidate === params.get('count'));
  if (!mode) return null;
  return {
    mode,
    categoryId: params.get('category') ?? undefined,
    size: params.get('size') ?? undefined,
  };
}

/** The items behind a number of the plan: counted as the server does (setup_counts.rs). */
export function setupItems<
  T extends { status: string; productCategory: string; attributes?: Record<string, string> },
>(items: readonly T[], filter: SetupFilter, categories: readonly Doc<'categories'>[] | undefined) {
  const within = filter.categoryId ? withSubcategories(filter.categoryId, categories) : undefined;
  return items.filter(
    (item) =>
      item.status !== 'rejected' &&
      (filter.mode === 'registered' || item.status !== 'announced') &&
      (!within || within.has(item.productCategory)) &&
      (filter.size === undefined || sizeKey(item.attributes?.size) === sizeKey(filter.size))
  );
}
