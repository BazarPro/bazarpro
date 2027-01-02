import { describe, expect, it } from 'vitest';
import { SORT_PATTERNS } from '../shared/sortCode';
import { basketLabelFile, buildSortSheetsPdf, sortSheetsFile } from './sortSheetsPdf';

const NOTE = 'Achte auf den Zusatzbuchstaben';

describe('sort sheets', () => {
  it('prints two sheets per page, one for each basket', () => {
    const sellers = [1, 2, 3].map((n) => ({ sortCode: n, name: `Verkäufer ${n}` }));
    expect(buildSortSheetsPdf(sellers).getNumberOfPages()).toBe(2);
  });

  it('names the file for all sheets and for one basket', () => {
    const seller = { sortCode: 66_647, name: 'Anna' };
    expect(sortSheetsFile([seller], NOTE).name).toBe('BazarPro-Sortierblaetter.pdf');
    expect(basketLabelFile(seller).name).toBe('BazarPro-Korb-Etikett.pdf');
  });

  it('warns on a single basket label about a look-alike basket of the bazaar', () => {
    const seller = { sortCode: 66_647, name: 'Anna' };
    expect(buildSortSheetsPdf([seller], NOTE).output()).not.toContain(NOTE);
    expect(buildSortSheetsPdf([seller], NOTE, [66_647, SORT_PATTERNS + 66_647]).output()).toContain(
      NOTE
    );
  });
});
