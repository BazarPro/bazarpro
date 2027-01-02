import { describe, expect, it, vi } from 'vitest';
import type { Id } from './api/types';
import { clampStart, labelPage, loadLabels, markPrinted, pageCount } from './labelSheets';

const id = (n: number) => `product${n}` as Id<'products'>;
const label = (n: number) => ({ productId: id(n), title: `Teil ${n}` });
const many = (count: number) => Array.from({ length: count }, (_, i) => label(i));
const ids = (labels: { productId: string }[]) => labels.map(({ productId }) => productId);

describe('label sheets', () => {
  it('asks the backend in batches, so a large bazaar fits', async () => {
    const query = vi.fn(async (_fn: unknown, args: { productIds: string[] }) => ({
      format: 'small',
      labels: args.productIds.map((productId) => ({ productId, title: 'Teil' })),
    }));
    const all = many(1201).map(({ productId }) => productId);
    const sections = await loadLabels({ query } as never, all, 'event1' as Id<'events'>);
    expect(query.mock.calls.map(([, args]) => args.productIds.length)).toEqual([500, 500, 201]);
    expect(sections).toHaveLength(1);
    expect(ids(sections[0].labels)).toEqual(all);
  });

  it('keeps items of bazaars with different sheets apart', async () => {
    const query = vi.fn().mockResolvedValue({
      format: 'standard',
      labels: [{ ...label(1), format: 'small' }, label(2), { ...label(3), format: 'small' }],
    });
    const sections = await loadLabels({ query } as never, [id(1), id(2), id(3)]);
    expect(sections.map(({ format, labels }) => [format, ids(labels)])).toEqual([
      ['small', [id(1), id(3)]],
      ['standard', [id(2)]],
    ]);
  });

  it('splits them into the same sheets as the PDF, also from a used one on', () => {
    const section = { format: 'small' as const, labels: many(42), startAt: 40 };
    expect(pageCount(section)).toBe(3);
    const pages = [0, 1, 2].map((page) => labelPage(section, page));
    expect(pages.map(({ labels }) => labels.length)).toEqual([1, 40, 1]);
    expect(pages.map(({ startAt }) => startAt)).toEqual([40, 1, 1]);
    expect(pages.flatMap(({ labels }) => ids(labels))).toEqual(ids(section.labels));
    expect(pageCount({ format: 'small', labels: [] })).toBe(0);
  });

  it('takes only places that are on the sheet', () => {
    expect([undefined, NaN, -3, 2.7, 99].map((start) => clampStart(start, 'standard'))).toEqual([
      1, 1, 1, 2, 12,
    ]);
  });

  it('does not fail the print when the mark is not saved', async () => {
    const mutation = vi.fn().mockRejectedValue(new Error('offline'));
    await expect(markPrinted({ mutation } as never, [id(1)])).resolves.toBeUndefined();
  });
});
