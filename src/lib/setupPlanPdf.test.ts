import { describe, expect, it } from 'vitest';
import type { Doc } from './api/types';
import { buildSetupPlanPdf, setupPlanRows } from './setupPlanPdf';
import type { SetupCategory } from './setupCounts';

const category = (label: string) => ({ _id: label, label }) as unknown as Doc<'categories'>;

const CLOTHES: SetupCategory = {
  category: category('Kleidung'),
  total: 7,
  sizes: [{ size: '98', count: 1 }],
  withoutSize: 0,
  children: [
    {
      category: category('Hosen'),
      total: 6,
      sizes: [
        { size: '92', count: 1 },
        { size: '104', count: 3 },
      ],
      withoutSize: 2,
      children: [],
    },
  ],
};

describe('setup plan on paper', () => {
  it('has a row per sub-category and one for what is left at the main one', () => {
    expect(setupPlanRows(CLOTHES)).toEqual([
      ['Ohne Unterkategorie', '98: 1', '1'],
      ['Hosen', '92: 1   104: 3   Ohne Größe: 2', '6'],
    ]);
  });

  it('goes on to a second page', () => {
    const plan = { title: 'Kinderbasar', mode: 'registered' as const, at: new Date(0), total: 7 };
    expect(buildSetupPlanPdf({ ...plan, categories: [CLOTHES] }).getNumberOfPages()).toBe(1);
    expect(
      buildSetupPlanPdf({
        ...plan,
        categories: Array.from({ length: 20 }, () => CLOTHES),
      }).getNumberOfPages()
    ).toBeGreaterThan(1);
  });
});
