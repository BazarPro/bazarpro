import { sellerDates, type DatedEvent } from './eventFeatures';
import type { Doc, Id } from '../lib/api/types';
import type { HelperPermission, Locale } from './constants';
import {
  berlinDayAt,
  berlinMinutes,
  berlinOffsetHours,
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
  /** The team counts on it */
  confirmed: boolean;
  /** Was there, or brought it: counts for the lower fees */
  attended: boolean;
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
  /** Only once it has begun */
  | { type: 'attend'; id: string; attended: boolean }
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
  attended: boolean;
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

export type EntryState = 'attended' | 'toCheck' | 'confirmed' | 'toConfirm';

/**
 * Where a promise stands: before it begins the team says yes to it, from then on only whether
 * they were there matters.
 */
export function entryState(
  entry: { confirmed: boolean; attended: boolean },
  task: { starts: number },
  now: number
): EntryState {
  if (entry.attended) return 'attended';
  if (task.starts <= now) return 'toCheck';
  return entry.confirmed ? 'confirmed' : 'toConfirm';
}

/** How a promise reads for the one who gave it, as a key of the texts */
export function promiseLabel(
  entry: { confirmed: boolean; attended: boolean },
  task: { supplies: boolean }
): 'attended' | 'brought' | 'done' | 'signed' {
  if (entry.attended) return task.supplies ? 'brought' : 'attended';
  return entry.confirmed ? 'done' : 'signed';
}

export type OwnTask = { entry: VolunteerEntry; task: VolunteerTask };

/** What somebody signed up for, from the plan as they see it, the earliest first */
export function ownTasks(plan: VolunteerPlan | undefined): OwnTask[] {
  return (plan?.entries ?? [])
    .flatMap((entry) => {
      const task = plan?.tasks.find((candidate) => candidate.id === entry.taskId);
      return task ? [{ entry, task }] : [];
    })
    .sort((a, b) => a.task.starts - b.task.starts);
}

/** The shift somebody is on right now, else the next one; what they bring is no shift. */
export function dueShift(own: OwnTask[], now: number) {
  const due = own.find(({ task }) => !task.supplies && task.ends > now);
  return due && { task: due.task, running: due.task.starts <= now };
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

/** Every drop-off and pickup; without own times an hour before and after the sale. */
function sellerSpans(event: EventTimes) {
  const { startDate, endDate } = event;
  const spans = (kind: 'dropoff' | 'pickup', starts: number, ends: number) => {
    const dates = sellerDates(event, kind);
    return dates.length > 0
      ? dates.map((date) => ({ starts: date.start, ends: date.end ?? ends }))
      : [{ starts, ends }];
  };
  return {
    dropoffs: spans('dropoff', startDate - hour, startDate),
    pickups: spans('pickup', endDate, endDate + hour),
  };
}

export function suggestedTasks(
  event: PlanningEvent,
  labels: Record<'setup' | 'intake' | 'checkout' | 'cafe' | 'pickup' | 'cleanup', string>
) {
  const { startDate: start, endDate: end } = event;
  const direct = event.features?.directSale;
  const { dropoffs, pickups } = sellerSpans(event);
  const lastPickup = pickups[pickups.length - 1];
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
  for (const { starts, ends } of dropoffs) {
    if (direct) add(labels.setup, starts, ends, 4);
    else add(labels.setup, starts - hour, starts, 4);
  }
  if (!direct) for (const { starts, ends } of dropoffs) add(labels.intake, starts, ends, 6);
  for (const { starts, ends } of openingHours(start, end)) {
    add(labels.checkout, starts, ends, 4);
    add(labels.cafe, starts, ends, 3);
  }
  if (!direct) for (const { starts, ends } of pickups) add(labels.pickup, starts, ends, 4);
  if (direct) for (const { starts, ends } of pickups) add(labels.cleanup, starts, ends, 4);
  else add(labels.cleanup, lastPickup.ends, lastPickup.ends + hour, 4);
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

type EventTimes = Pick<PlanningEvent, 'startDate' | 'endDate'> & DatedEvent;
export type PhaseName = 'dropoff' | 'sale' | 'pickup';
type Phase = { name: PhaseName; starts: number; ends: number };

/** The drop-offs, the sale of each day and the pickups. */
export function phasesOf(event: EventTimes): Phase[] {
  const { dropoffs, pickups } = sellerSpans(event);
  const phases: Phase[] = [
    ...dropoffs.map((span) => ({ name: 'dropoff' as const, ...span })),
    ...openingHours(event.startDate, event.endDate).map((day) => ({
      name: 'sale' as const,
      ...day,
    })),
    ...pickups.map((span) => ({ name: 'pickup' as const, ...span })),
  ];
  return phases.filter(({ starts, ends }) => ends > starts);
}

type Span = { starts: number; ends: number };
const contains = (outer: Span, inner: Span) =>
  outer.starts <= inner.starts && inner.ends <= outer.ends;
const overlap = (a: Span, b: Span) => Math.min(a.ends, b.ends) - Math.max(a.starts, b.starts);

/** The phase a task lies in completely; none for setting up, clearing up and the like */
export const phaseOf = (task: Span, event: EventTimes): PhaseName | undefined =>
  phasesOf(event).find((phase) => contains(phase, task))?.name;

/** Whether a task that belongs to a phase reaches beyond it, on every day */
export const leavesPhase = (task: Span, name: PhaseName, event: EventTimes) =>
  !phasesOf(event).some((phase) => phase.name === name && contains(phase, task));

const QUARTER = 15 * 60000;

/** As long after `to` as `date` is after `from` on the clock, across daylight saving changes */
function moveClock(date: number, from: number, to: number): number {
  const moved = date + to - from;
  const change =
    berlinOffsetHours(date) -
    berlinOffsetHours(from) -
    berlinOffsetHours(moved) +
    berlinOffsetHours(to);
  return moved + change * hour;
}

/**
 * The schedule of an earlier bazaar for a new one, without who signed up. A task moves with the
 * phase it was in, and gets longer or shorter with it (#476): the checkout covers the whole
 * sale again, the pickup starts with the pickup. Before, after and in between it keeps its
 * distance. Bazaars with another number of days have no days to match, there all moves with
 * the start. `phase` is where the task was, to notice when it is not there any more.
 */
export function copyTasks(
  plan: VolunteerPlan,
  source: EventTimes,
  target: EventTimes
): (TaskDetails & { phase?: PhaseName })[] {
  const [before, after] = [phasesOf(source), phasesOf(target)];
  const days = (phases: Phase[]) => phases.filter(({ name }) => name === 'sale');
  const pairs =
    days(before).length === days(after).length
      ? before.flatMap((from) => {
          const index = before.filter(({ name }) => name === from.name).indexOf(from);
          const to = after.filter(({ name }) => name === from.name)[index];
          return to ? [{ from, to }] : [];
        })
      : [];

  function move(task: Span): Span {
    if (pairs.length === 0) {
      const [starts, ends] = [task.starts, task.ends].map((date) =>
        moveClock(date, source.startDate, target.startDate)
      );
      return { starts, ends };
    }
    const home = pairs.reduce((best, pair) =>
      overlap(pair.from, task) > overlap(best.from, task) ? pair : best
    );
    const point = (date: number) => {
      const at = { starts: date, ends: date };
      const pair = contains(home.from, at) ? home : pairs.find(({ from }) => contains(from, at));
      if (!pair) {
        const [from, to] = pairs
          .flatMap(({ from, to }) => [
            [from.starts, to.starts],
            [from.ends, to.ends],
          ])
          .reduce((a, b) => (Math.abs(b[0] - date) < Math.abs(a[0] - date) ? b : a));
        return moveClock(date, from, to);
      }
      const { from, to } = pair;
      const [length, next] = [from.ends - from.starts, to.ends - to.starts];
      if (date === from.ends) return to.ends;
      if (date === from.starts || length === next) return moveClock(date, from.starts, to.starts);
      const scaled = to.starts + ((date - from.starts) / length) * next;
      return Math.min(to.ends, Math.max(to.starts, Math.round(scaled / QUARTER) * QUARTER));
    };
    const starts = point(task.starts);
    return { starts, ends: Math.max(point(task.ends), starts + QUARTER) };
  }

  return plan.tasks.map((task) => ({
    title: task.title,
    ...move(task),
    supplies: task.supplies,
    variants: task.variants,
    instructions: task.instructions,
    capacity: task.capacity,
    permissions: task.permissions,
    sellers: task.sellers,
    external: task.external,
    phase: phaseOf(task, source),
  }));
}
