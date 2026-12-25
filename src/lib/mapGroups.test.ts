import { describe, expect, it } from 'vitest';
import { groupByDistance } from './mapGroups';

const at = (item: string, x: number, y: number) => ({ item, point: [x, y] as [number, number] });

describe('groupByDistance', () => {
  it('puts what is close together into one group in the middle', () => {
    const groups = groupByDistance([at('a', 0, 0), at('b', 100, 0), at('c', 10, 0)], 20);
    expect(groups.map((group) => group.items)).toEqual([['a', 'c'], ['b']]);
    expect(groups[0].center).toEqual([5, 0]);
  });

  it('separates them closer up, but never those at the same place', () => {
    const items = [at('a', 0, 0), at('b', 10, 0), at('c', 0, 0)];
    expect(groupByDistance(items, 5).map((group) => group.items)).toEqual([['a', 'c'], ['b']]);
  });
});
