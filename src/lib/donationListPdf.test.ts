import { describe, expect, it } from 'vitest';
import { buildDonationListPdf, donationRows } from './donationListPdf';

const items = [
  { title: 'Mantel', locationLabel: 'Tisch 4', vendorName: 'Erika Muster' },
  { title: 'Rad' },
];

describe('the donation list (#495)', () => {
  it('names items and places, but no sellers', () => {
    expect(donationRows(items)).toEqual([
      ['', 'Mantel', 'Tisch 4'],
      ['', 'Rad', ''],
    ]);
  });

  it('starts new pages for a long list and keeps room for the signature', () => {
    const event = {
      title: 'Herbstbasar',
      startDate: 0,
      features: { donationPurpose: 'Kleiderkammer' },
    };
    expect(buildDonationListPdf(event, items).getNumberOfPages()).toBe(1);
    const many = Array.from({ length: 80 }, (_, n) => ({ title: `Artikel ${n}` }));
    expect(buildDonationListPdf(event, many).getNumberOfPages()).toBeGreaterThan(2);
  });
});
