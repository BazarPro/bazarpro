import { describe, expect, it } from 'vitest';
import type { Doc, Id, SetupCount } from './api/types';
import {
  compareSizes,
  readSetupFilter,
  setupFilterParams,
  setupItems,
  setupPlan,
  type SetupFilter,
} from './setupCounts';

const SIZE = { _id: 'size', key: 'size', label: 'Größe', short: true, notFoundButton: false };
const CATEGORIES = [
  { _id: 'clothes', label: 'Kleidung', fieldList: [SIZE] },
  { _id: 'trousers', label: 'Hosen', parentCategory: 'clothes', fieldList: [SIZE] },
  { _id: 'jackets', label: 'Jacken', parentCategory: 'clothes', fieldList: [SIZE] },
  { _id: 'toys', label: 'Spielzeug', fieldList: [] },
] as unknown as Doc<'categories'>[];

/** Items as the list of the team has them; the counts as the server groups them */
const ITEMS = [
  ['trousers', '104', 'announced'],
  ['trousers', ' 104 ', 'available'],
  ['trousers', '92', 'sold'],
  ['trousers', undefined, 'returned'],
  ['trousers', '92', 'rejected'],
  ['jackets', 'xl', 'announced'],
  ['jackets', 'XL', 'available'],
  ['jackets', 'S', 'available'],
  ['toys', undefined, 'announced'],
].map(([productCategory, size, status]) => ({
  productCategory: productCategory!,
  status: status!,
  attributes: size === undefined ? undefined : { size },
}));
const COUNTS: SetupCount[] = ITEMS.filter((item) => item.status !== 'rejected').map((item) => ({
  categoryId: item.productCategory as Id<'categories'>,
  size: item.attributes?.size.trim(),
  registered: 1,
  accepted: item.status === 'announced' ? 0 : 1,
}));

describe('compareSizes', () => {
  it('sorts numbers, then letters, then the rest', () => {
    const sizes = ['XL', '104', 'Einheitsgröße', '92', 'S', '38,5', '38', 'XXL', '3XL', '98/104'];
    expect([...sizes, 'M', 'XS', '188'].sort(compareSizes)).toEqual([
      ...['38', '38,5', '92', '98/104', '104', '188'],
      ...['XS', 'S', 'M', 'XL', 'XXL', '3XL'],
      'Einheitsgröße',
    ]);
  });
});

describe('setupPlan', () => {
  it('sums up sub-categories, joins spellings and keeps missing sizes apart', () => {
    const plan = setupPlan(COUNTS, 'registered', CATEGORIES);
    expect(plan.total).toBe(8);
    const [clothes, toys] = plan.categories;
    expect(clothes).toMatchObject({ total: 7, sizes: [], withoutSize: 0 });
    expect(
      clothes.children.map((child) => [child.category._id, child.sizes, child.withoutSize])
    ).toEqual([
      [
        'trousers',
        [
          { size: '92', count: 1 },
          { size: '104', count: 2 },
        ],
        1,
      ],
      [
        'jackets',
        [
          { size: 'S', count: 1 },
          { size: 'XL', count: 2 },
        ],
        0,
      ],
    ]);
    // Toys have no size field: nothing is missing
    expect(toys).toMatchObject({ total: 1, withoutSize: 0 });
  });

  it('leaves out what nobody handed in', () => {
    const plan = setupPlan(COUNTS, 'accepted', CATEGORIES);
    expect(plan.total).toBe(5);
    expect(plan.categories.map((entry) => entry.category._id)).toEqual(['clothes']);
  });

  it('shows the number of items the list behind it has', () => {
    for (const mode of ['registered', 'accepted'] as const) {
      const listed = (filter: Omit<SetupFilter, 'mode'>) => {
        const params = new URLSearchParams(setupFilterParams({ mode, ...filter }));
        return setupItems(ITEMS, readSetupFilter(params)!, CATEGORIES).length;
      };
      const plan = setupPlan(COUNTS, mode, CATEGORIES);
      expect(listed({})).toBe(plan.total);
      for (const entry of plan.categories.flatMap((main) => [main, ...main.children])) {
        const categoryId = entry.category._id;
        expect(listed({ categoryId })).toBe(entry.total);
        for (const { size, count } of entry.sizes) {
          expect(listed({ categoryId, size })).toBe(count);
        }
        if (entry.withoutSize) expect(listed({ categoryId, size: '' })).toBe(entry.withoutSize);
      }
    }
    expect(readSetupFilter(new URLSearchParams('category=toys'))).toBeNull();
  });
});
