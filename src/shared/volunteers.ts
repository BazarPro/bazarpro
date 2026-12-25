import type { Doc, Id } from '../lib/api/types';
import type { HelperPermission, Locale } from './constants';
import {
  berlinDayAt,
  berlinMinutes,
  berlinStartOfDay,
  formatBerlinDate,
  formatBerlinRange,
  formatBerlinTime,
} from './berlinTime';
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
  /** Sellers see it and sign up alone */
  sellers: boolean;
  /** People without an account sign up through the link of the plan */
  external: boolean;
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
  /** Of a guest who signed up through the link; none when the team wrote them down */
  guestEmail?: string | null;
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
  | { type: 'release'; id: string; released: boolean }
  | { type: 'external'; ids: string[]; external: boolean };

/** The bazaar as somebody with only a link sees it */
export type GuestEvent = { title: string; place: string; startDate: number; endDate: number };
/** A task opened to people without an account: times and places left, nobody's name */
export type GuestTask = {
  id: string;
  title: string;
  starts: number;
  ends: number;
  supplies: boolean;
  free: number;
  /** Left of each variety */
  variants: Record<string, number>;
};
export type GuestPlan = { event: GuestEvent; open: boolean; tasks: GuestTask[] };
export type GuestWish = { task: string; variant?: string };
export type GuestEntry = {
  id: string;
  title: string;
  starts: number;
  ends: number;
  supplies: boolean;
  instructions: string;
  variant: string | null;
  confirmed: boolean;
};
/** What the link in the mail to a guest shows */
export type GuestSignup = {
  event: GuestEvent;
  contact: string;
  name: string;
  email: string;
  /** Not confirmed yet */
  wishes: (GuestTask & { variant: string | null; possible: boolean })[];
  entries: GuestEntry[];
  /** The link of the plan, while it is open */
  link: string | null;
};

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
export function taskTime(task: { starts: number; ends: number }, locale: Locale): string {
  return formatBerlinDate(task.starts) === formatBerlinDate(task.ends)
    ? `${formatBerlinTime(task.starts)}–${formatBerlinTime(task.ends)}`
    : formatBerlinRange(task.starts, task.ends, locale);
}

/** The tasks in order, one group per day */
export function byDay<T extends { starts: number }>(tasks: T[], locale: Locale) {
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
const MORNING = 9 * 60;
const EVENING = 18 * 60;

/**
 * When a bazaar is open, one entry per day. It only has a start and an end: over several
 * days they count as the hours of each day. A bazaar that closes earlier than it opens
 * (Friday 14:00 to Sunday 12:00) goes on until the evening and opens in the morning.
 */
export function openingHours(start: number, end: number): { starts: number; ends: number }[] {
  // One day, or one night
  if (berlinStartOfDay(start) === berlinStartOfDay(end) || end - start <= 12 * hour)
    return [{ starts: start, ends: end }];
  const from = berlinMinutes(start);
  const to = berlinMinutes(end);
  const daily = to > from;
  const days = Math.round((berlinStartOfDay(end) - berlinStartOfDay(start)) / (24 * hour));
  return Array.from({ length: days + 1 }, (_, day) => ({
    starts:
      day === 0
        ? start
        : berlinDayAt(start, day, daily ? from : day === days ? Math.min(MORNING, to) : MORNING),
    ends:
      day === days
        ? end
        : berlinDayAt(start, day, daily ? to : day === 0 ? Math.max(EVENING, from) : EVENING),
  })).filter(({ starts, ends }) => ends > starts);
}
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
        sellers: true,
        external: false,
      });
  }
  add(labels.setup, direct ? intake : intake - hour, direct ? (l?.dropoffEnd ?? start) : intake, 4);
  if (!direct) add(labels.intake, intake, l?.dropoffEnd ?? start, 6);
  for (const { starts, ends } of openingHours(start, end)) {
    add(labels.checkout, starts, ends, 4);
    add(labels.cafe, starts, ends, 3);
  }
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
    sellers: task.sellers,
    external: task.external,
  }));
}
