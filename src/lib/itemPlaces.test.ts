import { describe, expect, it } from 'vitest';
import type { Id, ItemPlaces } from './api/types';
import { fitting, fullPlace, placesAfter } from './itemPlaces';

const CATEGORIES = [
  { _id: 'toys' },
  { _id: 'shoes' },
  { _id: 'boots', parentCategory: 'shoes' },
  { _id: 'sandals', parentCategory: 'shoes' },
];
const id = (value: string) => value as Id<'categories'>;
const PLACES: ItemPlaces = {
  limit: 5,
  taken: 1,
  categories: [
    { categoryId: id('boots'), limit: 1, taken: 0 },
    { categoryId: id('shoes'), limit: 3, taken: 1 },
  ],
};
const left = (...changes: [string[]?, string[]?]) =>
  placesAfter(PLACES, CATEGORIES, ...changes).map((place) => [
    place.categoryId ?? 'all',
    place.left,
  ]);

describe('placesAfter', () => {
  it('counts a sub-category for itself, its main category and in total', () => {
    expect(left()).toEqual([
      ['all', 4],
      ['shoes', 2],
      ['boots', 1],
    ]);
    expect(left(['boots', 'boots', 'toys'], ['sandals'])).toEqual([
      ['all', 2],
      ['shoes', 1],
      ['boots', -1],
    ]);
    expect(placesAfter(null, CATEGORIES)).toEqual([]);
    expect(placesAfter(undefined, undefined)).toEqual([]);
  });
});

describe('fitting', () => {
  it('fills the places in order and names the limit that was reached', () => {
    const items = ['boots', 'boots', 'sandals', 'sandals', 'toys', 'toys', 'toys'].map(
      (productCategory, index) => ({ productCategory, index })
    );
    const { fit, full } = fitting(items, placesAfter(PLACES, CATEGORIES), CATEGORIES);
    // One pair of boots, one more of sandals, then toys until the total is reached
    expect(fit.map((item) => item.index)).toEqual([0, 2, 4, 5]);
    expect(full?.categoryId).toBe('boots');
  });

  it('knows which limit is full for a category', () => {
    const places = placesAfter(PLACES, CATEGORIES, ['sandals', 'sandals']);
    expect(fullPlace(places, 'boots', CATEGORIES)?.categoryId).toBe('shoes');
    expect(fullPlace(places, 'toys', CATEGORIES)).toBeUndefined();
  });
});
