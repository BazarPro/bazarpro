import { describe, expect, it } from 'vitest';
import type { Id, TeamReservation } from './api/types';
import { buildPackingListPdf, packingRows } from './packingListPdf';

type Item = TeamReservation['items'][number];
const item = (title: string, extra: Partial<Item> = {}): Item => ({ title, price: 5, ...extra });

const reservation = (items: Item[], number = 1): TeamReservation => ({
  _id: `r${number}` as Id<'reservations'>,
  number,
  name: 'Erika Muster',
  confirmedAt: Date.UTC(2026, 9, 17, 9),
  items,
});

describe('packing list', () => {
  it('goes through the hall place by place and leaves out what is gone', () => {
    const rows = packingRows(
      reservation([
        item('Puzzle', { locationLabel: 'Regal 10', sellerNumber: 3 }),
        item('Jacke', { locationLabel: 'Regal 2', sellerNumber: 12, internalNote: 'Haken 4' }),
        item('Buch', { locationLabel: 'Regal 2', sellerNumber: 4 }),
        item('Verkauft', { locationLabel: 'Regal 1', releasedAs: 'sold' }),
      ])
    );
    expect(rows.map((row) => row.slice(1))).toEqual([
      ['Regal 2', 'Buch', 'Nr. 4', '5,00 €'],
      ['Regal 2', 'Jacke\nHaken 4', 'Nr. 12', '5,00 €'],
      ['Regal 10', 'Puzzle', 'Nr. 3', '5,00 €'],
    ]);
  });

  it('continues on the next page', () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      reservation([item('Jacke'), item('Hose')], index + 1)
    );
    const doc = buildPackingListPdf('Kinderbasar', Date.UTC(2026, 9, 18, 9), many);
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    expect(buildPackingListPdf('Kinderbasar', 0, many.slice(0, 1)).getNumberOfPages()).toBe(1);
  });
});
