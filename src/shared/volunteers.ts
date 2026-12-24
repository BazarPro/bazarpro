import type { Doc, Id } from '../lib/api/types';
import type { HelperPermission, Locale } from './constants';
import { formatBerlinDate, formatBerlinRange, formatBerlinTime } from './berlinTime';
export type PlanningEvent = Pick<
  Doc<'events'>,
  | '_id'
  | 'title'
  | 'location'
  | 'organizerId'
  | 'startDate'
  | 'endDate'
  | 'sellerLogistics'
  | 'features'
  | 'commission'
>;
export type TaskDetails = {
  title: string;
  starts: number;
  ends: number;
  capacity: number;
  supplies: boolean;
  instructions: string;
  variants: Record<string, number>;
  /** What who does the shift may do in the app */
  permissions: HelperPermission[];
};
export type VolunteerTask = TaskDetails & {
  id: string;
  taken: number;
  counts: Record<string, number>;
};
export type VolunteerEntry = {
  id: string;
  taskId: string;
  userId: Id<'users'> | null;
  guest: string | null;
  variant: string | null;
  confirmed: boolean;
  /** The rights of the shift apply: put down by the organizer, or released by them */
  released: boolean;
};
export type VolunteerPlan = {
  tasks: VolunteerTask[];
  entries: VolunteerEntry[];
};
export type VolunteerAction =
  | { type: 'add'; tasks: TaskDetails[] }
  | { type: 'edit'; id: string; task: TaskDetails }
  | { type: 'delete' | 'leave'; id: string }
  | { type: 'join'; id: string; seller?: string; guest?: string; variant?: string }
  | { type: 'confirm'; id: string; confirmed: boolean }
  | { type: 'release'; id: string; released: boolean };

/** How many of a variety are promised already */
export function takenOf(task: VolunteerTask, variant: string): number {
  return Object.hasOwn(task.counts, variant) ? task.counts[variant] : 0;
}

/** Places left: the total, or less when the varieties together allow less */
export function freePlaces(task: VolunteerTask): number {
  const total = task.capacity - task.taken;
  const variants = Object.entries(task.variants);
  if (!variants.length) return total;
  return Math.min(
    total,
    variants.reduce((sum, [name, limit]) => sum + limit - takenOf(task, name), 0)
  );
}

/** Places taken and in total over several tasks */
export function staffing(tasks: VolunteerTask[]) {
  const taken = tasks.reduce((sum, task) => sum + task.taken, 0);
  const free = tasks.reduce((sum, task) => sum + freePlaces(task), 0);
  return { taken, free, total: taken + free };
}

/** "9:00–11:00", with the days when it goes past midnight */
export function taskTime(task: Pick<TaskDetails, 'starts' | 'ends'>, locale: Locale): string {
  return formatBerlinDate(task.starts) === formatBerlinDate(task.ends)
    ? `${formatBerlinTime(task.starts)}–${formatBerlinTime(task.ends)}`
    : formatBerlinRange(task.starts, task.ends, locale);
}

/** The tasks in order, one group per day */
export function byDay<T extends TaskDetails>(tasks: T[], locale: Locale) {
  const days: { day: string; tasks: T[] }[] = [];
  for (const task of tasks) {
    const day = formatBerlinDate(task.starts, locale);
    const last = days.at(-1);
    if (last?.day === day) last.tasks.push(task);
    else days.push({ day, tasks: [task] });
  }
  return days;
}

const hour = 3600000;
export function suggestedTasks(
  event: PlanningEvent,
  labels: Record<'setup' | 'intake' | 'checkout' | 'cafe' | 'pickup' | 'cleanup', string>
) {
  const { startDate: start, endDate: end, sellerLogistics: l } = event;
  const direct = event.features?.directSale;
  const intake = l?.dropoffStart ?? start - hour;
  const pickup = l?.pickupEnd ?? end + hour;
  const tasks: TaskDetails[] = [];
  function add(title: string, starts: number, ends: number, capacity: number) {
    if (ends > starts)
      tasks.push({
        title,
        starts,
        ends,
        capacity,
        instructions: '',
        variants: {},
        permissions: [],
        supplies: false,
      });
  }
  add(labels.setup, direct ? intake : intake - hour, direct ? (l?.dropoffEnd ?? start) : intake, 4);
  if (!direct) add(labels.intake, intake, l?.dropoffEnd ?? start, 6);
  add(labels.checkout, start, end, 4);
  add(labels.cafe, start, end, 3);
  if (!direct) add(labels.pickup, l?.pickupStart ?? end, pickup, 4);
  add(
    labels.cleanup,
    direct ? (l?.pickupStart ?? end) : pickup,
    direct ? pickup : pickup + hour,
    4
  );
  return tasks;
}

export function splitTask(task: TaskDetails, minutes: number) {
  const rows: TaskDetails[] = [];
  if (!Number.isInteger(minutes) || minutes < 15 || task.ends - task.starts > minutes * 60000 * 250)
    return rows;
  for (let starts = task.starts; starts < task.ends; starts += minutes * 60000) {
    rows.push({ ...task, starts, ends: Math.min(task.ends, starts + minutes * 60000) });
  }
  return rows;
}

// Copy only the schedule. Keep the local wall clock across daylight saving changes.
export function copyTasks(plan: VolunteerPlan, source: number, target: number): TaskDetails[] {
  const offset = target - source;
  const move = (date: number) =>
    date +
    offset +
    (new Date(date + offset).getTimezoneOffset() -
      new Date(date).getTimezoneOffset() -
      new Date(target).getTimezoneOffset() +
      new Date(source).getTimezoneOffset()) *
      60000;
  return plan.tasks.map(({ starts, ends, ...task }) => ({
    title: task.title,
    starts: move(starts),
    ends: move(ends),
    supplies: task.supplies,
    variants: task.variants,
    instructions: task.instructions,
    capacity: task.capacity,
    permissions: task.permissions,
  }));
}
