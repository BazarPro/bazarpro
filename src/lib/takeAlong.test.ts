import { describe, expect, it } from 'vitest';
import type { Id } from './api/types';
import { leftFromLast, oldLabelsFit, takeAlongState } from './takeAlong';

const item = {
  _id: 'p1' as Id<'products'>,
  title: 'Bobbycar',
  price: 20,
  images: ['i1'],
  productCategory: 'toys',
  sold: false,
  eventIds: ['old'],
};
const target = { _id: 'new', title: 'Frühjahrsbasar', categories: ['toys'], features: {} };
const categories = [{ _id: 'toys' }, { _id: 'clothes' }] as never;

describe('takeAlongState', () => {
  it.each([
    ['ready', item, target],
    ['sold', { ...item, sold: true }, target],
    ['donated', { ...item, donated: true }, target],
    ['there', { ...item, eventIds: ['old', 'new'] }, target],
    ['category', item, { ...target, categories: ['clothes'] }],
    ['incomplete', { ...item, images: [] }, target],
    ['ready', { ...item, images: [] }, { ...target, features: { photosOptional: true } }],
  ])('%s', (state, product, event) => {
    expect(takeAlongState(product, event, categories)).toBe(state);
  });
});

it('a printed seller number fits one bazaar only', () => {
  const universal = { features: { labelMark: 'universal' as const } };
  const numbered = { features: { labelMark: 'sellerNumber' as const } };
  expect(oldLabelsFit(universal, {})).toBe(true);
  expect(oldLabelsFit(universal, { features: { labelMark: 'none' } })).toBe(true);
  expect(oldLabelsFit(numbered, universal)).toBe(false);
  expect(oldLabelsFit(universal, numbered)).toBe(false);
  expect(oldLabelsFit(numbered, numbered)).toBe(false);
});

describe('leftFromLast', () => {
  const events = [
    { _id: 'older', endDate: 10 },
    { _id: 'old', endDate: 20 },
    { _id: 'new', endDate: 100 },
  ];
  const left = (products: (typeof item)[], now = 50) =>
    leftFromLast(products, events, target, categories, now);
  const older = { ...item, eventIds: ['older'] };
  const taken = { ...item, eventIds: ['old', 'new'] };

  it('finds what is left of the latest bazaar with something left', () => {
    expect(left([older, taken])).toEqual({ event: events[0], products: [older] });
    expect(left([taken, { ...item, sold: true }])).toBe(undefined);
  });
  it('leaves out what the next bazaar does not take', () => {
    expect(left([{ ...item, productCategory: 'clothes' }])).toBe(undefined);
  });
  it('forgets what was left long ago', () => {
    expect(left([item], 500 * 24 * 3600 * 1000)).toBe(undefined);
  });
});
