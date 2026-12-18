import type { Doc, Id } from '../lib/api/types';
export type PlanningEvent = Pick<
  Doc<'events'>,
  '_id' | 'organizerId' | 'startDate' | 'endDate' | 'sellerLogistics' | 'features'
>;
export type TaskDetails = {
  title: string;
  starts: number;
  ends: number;
  capacity: number;
  supplies: boolean;
  instructions: string;
  variants: Record<string, number>;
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
};
export type Reward = { supplies: boolean; minimum: number; groupId: string };
export type VolunteerPlan = {
  tasks: VolunteerTask[];
  entries: VolunteerEntry[];
  rewards: Reward[];
};
export type VolunteerAction =
  | { type: 'add'; tasks: TaskDetails[]; rules?: Reward[] }
  | { type: 'edit'; id: string; task: TaskDetails }
  | { type: 'delete' | 'leave'; id: string }
  | { type: 'join'; id: string; seller?: string; guest?: string; variant?: string }
  | { type: 'confirm'; id: string; confirmed: boolean }
  | { type: 'rewards'; rules: Reward[] };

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
  return plan.tasks.map(({ title, starts, ends, supplies, variants, instructions, capacity }) => ({
    title,
    starts: move(starts),
    ends: move(ends),
    supplies,
    variants,
    instructions,
    capacity,
  }));
}
