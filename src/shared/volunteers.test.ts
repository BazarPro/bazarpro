import { describe, expect, it } from 'vitest';
import { formatBerlinRange, formatBerlinTime } from './berlinTime';
import {
  copyTasks,
  leavesPhase,
  openingHours,
  phasesOf,
  type VolunteerPlan,
  dueShift,
  ownTasks,
} from './volunteers';

const hours = (start: string, end: string) =>
  openingHours(Date.parse(start), Date.parse(end)).map(({ starts, ends }) =>
    formatBerlinRange(starts, ends).replace(/ 20\d\d/, '')
  );

describe('openingHours', () => {
  it('gives every day its hours, without the nights', () => {
    expect(hours('2027-01-09T10:00+01:00', '2027-01-10T16:00+01:00')).toEqual([
      'Samstag, 9. Januar, 10:00–16:00 Uhr',
      'Sonntag, 10. Januar, 10:00–16:00 Uhr',
    ]);
  });

  it('keeps the clock when summer time starts or ends', () => {
    expect(hours('2027-03-27T10:00+01:00', '2027-03-28T16:00+02:00')).toEqual([
      'Samstag, 27. März, 10:00–16:00 Uhr',
      'Sonntag, 28. März, 10:00–16:00 Uhr',
    ]);
    expect(hours('2026-10-24T10:00+02:00', '2026-10-26T16:00+01:00')).toHaveLength(3);
    expect(hours('2026-10-24T10:00+02:00', '2026-10-26T16:00+01:00')[1]).toBe(
      'Sonntag, 25. Oktober, 10:00–16:00 Uhr'
    );
  });

  it('closes in the evening when the last day ends before the first one starts', () => {
    expect(hours('2027-01-08T14:00+01:00', '2027-01-10T12:00+01:00')).toEqual([
      'Freitag, 8. Januar, 14:00–18:00 Uhr',
      'Samstag, 9. Januar, 9:00–18:00 Uhr',
      'Sonntag, 10. Januar, 9:00–12:00 Uhr',
    ]);
  });

  it('leaves a single day and a night alone', () => {
    expect(hours('2027-01-09T10:00+01:00', '2027-01-09T16:00+01:00')).toHaveLength(1);
    expect(hours('2027-01-09T20:00+01:00', '2027-01-10T01:00+01:00')).toHaveLength(1);
  });
});

describe('phasesOf', () => {
  it('has one phase per drop-off, without the night between them', () => {
    const at = (time: string) => Date.parse(`2027-01-${time}:00+01:00`);
    const second = { start: at('09T08:00'), end: at('09T09:00') };
    const phases = phasesOf({
      startDate: at('09T10:00'),
      endDate: at('09T14:00'),
      sellerLogistics: { dropoffStart: at('08T16:00'), dropoffEnd: at('08T19:00') },
      features: { extraDates: [{ kind: 'dropoff', label: '', ...second }] },
    });
    expect(phases.map(({ name, starts }) => [name, formatBerlinTime(starts)])).toEqual([
      ['dropoff', '16:00'],
      ['dropoff', '8:00'],
      ['sale', '10:00'],
      ['pickup', '14:00'],
    ]);
  });
});

describe('copyTasks (#476)', () => {
  type Shift = [title: string, from: string, until: string];
  const at = (day: string, time: string) => Date.parse(`${day}T${time}:00${zone(day)}`);
  const zone = (day: string) => (day < '2027-03-28' ? '+01:00' : '+02:00');
  const bazaar = (day: string, [start, end]: string[], pickup?: string[], dropoff?: string[]) => ({
    startDate: at(day, start),
    endDate: at(day, end),
    sellerLogistics: {
      dropoffStart: dropoff && at(day, dropoff[0]),
      dropoffEnd: dropoff && at(day, dropoff[1]),
      pickupStart: pickup && at(day, pickup[0]),
      pickupEnd: pickup && at(day, pickup[1]),
    },
  });
  const planOf = (day: string, shifts: Shift[]): VolunteerPlan => ({
    entries: [],
    tasks: shifts.map(([title, from, until], index) => ({
      id: String(index),
      title,
      starts: at(day, from),
      ends: at(day, until),
      capacity: 2,
      taken: 1,
      counts: {},
      supplies: false,
      instructions: '',
      variants: {},
      permissions: [],
      sellers: true,
      external: false,
    })),
  });
  const times = (tasks: ReturnType<typeof copyTasks>) =>
    tasks.map(
      ({ title, starts, ends }) => `${title} ${formatBerlinTime(starts)}–${formatBerlinTime(ends)}`
    );

  it('fits the shifts of a shorter bazaar to a longer one', () => {
    const old = bazaar('2026-10-10', ['10:00', '14:00'], ['14:00', '16:00'], ['08:00', '09:30']);
    const next = bazaar('2027-03-13', ['09:00', '15:00'], ['15:30', '17:30'], ['07:00', '08:30']);
    const plan = planOf('2026-10-10', [
      ['Aufbau', '07:00', '08:00'],
      ['Annahme', '08:00', '09:30'],
      ['Kasse', '10:00', '14:00'],
      ['Kuchen früh', '10:00', '12:00'],
      ['Kuchen spät', '12:00', '14:00'],
      ['Rückgabe', '14:00', '16:00'],
      ['Abbau', '16:00', '17:00'],
    ]);
    const copied = copyTasks(plan, old, next);
    expect(times(copied)).toEqual([
      'Aufbau 6:00–7:00',
      'Annahme 7:00–8:30',
      'Kasse 9:00–15:00',
      'Kuchen früh 9:00–12:00',
      'Kuchen spät 12:00–15:00',
      'Rückgabe 15:30–17:30',
      'Abbau 17:30–18:30',
    ]);
    expect(copied.map(({ phase }) => phase)).toEqual([
      undefined,
      'dropoff',
      'sale',
      'sale',
      'sale',
      'pickup',
      undefined,
    ]);
    expect(copied.some(({ phase, ...task }) => phase && leavesPhase(task, phase, next))).toBe(
      false
    );
  });

  it('only moves the shifts when the times are the same, also across summer time', () => {
    const old = bazaar('2027-03-13', ['10:00', '14:00']);
    const next = bazaar('2027-04-10', ['10:00', '14:00']);
    const shifts: Shift[] = [
      ['Aufbau', '07:20', '08:50'],
      ['Kasse', '11:10', '12:40'],
      ['Abbau', '15:00', '16:00'],
    ];
    expect(times(copyTasks(planOf('2027-03-13', shifts), old, next))).toEqual([
      'Aufbau 7:20–8:50',
      'Kasse 11:10–12:40',
      'Abbau 15:00–16:00',
    ]);
  });

  it('keeps the distance to the start when the number of days differs, and it shows', () => {
    const old = bazaar('2026-10-10', ['10:00', '14:00']);
    const next = {
      ...bazaar('2027-03-13', ['09:00', '12:00']),
      endDate: at('2027-03-14', '12:00'),
    };
    const [desk] = copyTasks(planOf('2026-10-10', [['Kasse', '10:00', '14:00']]), old, next);
    expect(times([desk])).toEqual(['Kasse 9:00–13:00']);
    expect(leavesPhase(desk, 'sale', next)).toBe(true);
  });
});

describe('the own shifts', () => {
  const HOUR = 3_600_000;
  const own = (id: string, starts: number, ends: number, supplies = false) => ({
    task: { id, title: id, starts, ends, supplies } as VolunteerPlan['tasks'][number],
    entry: { id: `e-${id}`, taskId: id } as VolunteerPlan['entries'][number],
  });
  const bring = own('Kuchen', 0, 9 * HOUR, true);
  const sale = own('Kasse', HOUR, 3 * HOUR);
  const teardown = own('Abbau', 5 * HOUR, 6 * HOUR);

  it('are those of the plan with an entry, the earliest first', () => {
    const plan: VolunteerPlan = {
      tasks: [teardown.task, sale.task, own('Annahme', 0, HOUR).task],
      entries: [teardown.entry, sale.entry, { ...bring.entry }],
    };
    expect(ownTasks(plan).map(({ task }) => task.id)).toEqual(['Kasse', 'Abbau']);
    expect(ownTasks(undefined)).toEqual([]);
  });

  it('tell what is due: the running one, else the next, never what one brings', () => {
    const all = [bring, sale, teardown];
    const due = (hours: number) => {
      const shift = dueShift(all, hours * HOUR);
      return shift && [shift.task.id, shift.running];
    };
    expect(due(0.5)).toEqual(['Kasse', false]);
    expect(due(1)).toEqual(['Kasse', true]);
    // Over at its end, not a moment later
    expect(due(3)).toEqual(['Abbau', false]);
    expect(due(7)).toBeUndefined();
  });
});
