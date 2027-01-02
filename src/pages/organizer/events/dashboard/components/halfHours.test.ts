import { describe, expect, it } from 'vitest';
import { daysOf, niceTop } from './halfHours';

const at = (time: string) => new Date(`2026-10-03T${time}:00+02:00`).getTime();
const slot = (time: string, revenue: number) => ({ at: at(time), revenue, items: 1 });

describe('daysOf', () => {
  it('fills the quiet half hours between two sales', () => {
    const [day] = daysOf([slot('11:00', 20), slot('09:30', 10)]);
    expect(day.slots.map((one) => one.revenue)).toEqual([10, 0, 0, 20]);
  });
  it('keeps the days apart instead of filling the night', () => {
    const next = { ...slot('09:00', 5), at: at('09:00') + 24 * 3600_000 };
    expect(daysOf([slot('17:30', 10), next]).map((day) => day.slots.length)).toEqual([1, 1]);
  });
});

it('ends the axis at a round number', () => {
  expect([0, 7, 101, 200, 383, 450].map(niceTop)).toEqual([10, 10, 200, 200, 400, 500]);
});
