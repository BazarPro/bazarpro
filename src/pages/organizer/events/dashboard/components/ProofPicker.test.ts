import { describe, expect, it } from 'vitest';
import { selectProofs } from './proofSelection';
const lines = [
  { productId: 'bike', title: 'Bike', price: 250 },
  { productId: 'bell', title: 'Bell', price: 4, categoryId: 'extras' },
];
const policy = {
  mode: 'suggest',
  minimum: 250,
  categories: [],
  contact: false,
  address: false,
} as const;
describe('purchase proof selection', () => {
  it('defaults to no records and uses the actual price including the threshold', () => {
    expect(selectProofs(undefined, lines, {})).toEqual([]);
    expect(selectProofs({ ...policy, categories: [] }, lines, {})).toEqual([{ productId: 'bike' }]);
    expect(selectProofs({ ...policy, categories: ['extras'] }, lines, {})).toHaveLength(2);
  });
  it('includes children of a selected main category below the minimum', () => {
    const tree = [{ _id: 'extras', parentCategory: 'accessories' }];
    expect(selectProofs({ ...policy, categories: ['accessories'] }, lines, {}, tree)).toHaveLength(
      2
    );
  });
  it('limits overrides to the cart and respects mandatory and disabled modes', () => {
    const choices = {
      bike: { selected: false },
      bell: { selected: true, coding: ' A ' },
      other: { selected: true },
    };
    for (const mode of ['off', 'request', 'all'] as const) {
      const selected = selectProofs({ ...policy, mode, categories: [] }, lines, choices);
      if (mode === 'request') expect(selected).toEqual([{ productId: 'bell', coding: 'A' }]);
      else expect(selected).toHaveLength(mode === 'off' ? 0 : 2);
    }
  });
});
