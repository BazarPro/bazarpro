import { expect, it } from 'vitest';
import { buildSellerListPdf, sellerRows } from './sellerListPdf';

it('lists the sellers by number, those without one last', () => {
  const rows = sellerRows([
    { name: 'Ohne Nummer', itemsAnnounced: 2 },
    { name: 'Zoe', sellerNumber: 12, itemsAnnounced: 3, itemsAccepted: 4 },
    { name: 'Ada', sellerNumber: 7, itemsAnnounced: 5 },
  ]);
  expect(rows.map((row) => row.slice(1))).toEqual([
    ['7', 'Ada', '5'],
    ['12', 'Zoe', '4 von 7 da'],
    ['', 'Ohne Nummer', '2'],
  ]);
});

it('goes on over several pages', () => {
  const sellers = Array.from({ length: 120 }, (_, i) => ({ name: `Name ${i}`, sellerNumber: i }));
  expect(buildSellerListPdf({ title: 'Kinderbasar' }, sellers).getNumberOfPages()).toBeGreaterThan(
    2
  );
});
