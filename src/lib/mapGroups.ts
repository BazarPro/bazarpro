import type { Point } from './postalMap';

export interface MapGroup<T> {
  items: T[];
  /** Where each item is, in the order of `items` */
  points: Point[];
  /** In the middle of its items */
  center: Point;
}

/**
 * Markers that would cover each other as one: every item joins the first group that begins
 * within `distance` map units of it. In the order of the items, so the groups stay the same
 * while the map is dragged.
 */
export function groupByDistance<T>(
  items: readonly { item: T; point: Point }[],
  distance: number
): MapGroup<T>[] {
  const groups: MapGroup<T>[] = [];
  for (const { item, point } of items) {
    const near = groups.find(
      ({ points: [first] }) => Math.hypot(first[0] - point[0], first[1] - point[1]) < distance
    );
    if (near) {
      near.items.push(item);
      near.points.push(point);
    } else {
      groups.push({ items: [item], points: [point], center: point });
    }
  }
  for (const group of groups) {
    const mean = (axis: 0 | 1) =>
      group.points.reduce((sum, point) => sum + point[axis], 0) / group.points.length;
    group.center = [mean(0), mean(1)];
  }
  return groups;
}
