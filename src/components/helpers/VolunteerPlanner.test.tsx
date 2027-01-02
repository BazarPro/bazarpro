import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { useQuery, useMutation } from '../../lib/api/react';
import { getFunctionName } from '../../lib/api/functions';
import type { Id } from '../../lib/api/types';
import { VolunteerPlanner } from './VolunteerPlanner';
import { VolunteerSignup } from './VolunteerSignup';
import type { VendorWithCalculations } from '../../lib/api/types';
import { toLocalValue } from '../../lib/eventDates';
import { volunteerPlanRows } from '../../lib/volunteerPlanPdf';
import {
  suggestedTasks,
  splitTask,
  copyTasks,
  type VolunteerPlan,
  type PlanningEvent,
} from '../../shared/volunteers';

vi.mock('../../lib/api/react', () => ({ useQuery: vi.fn(), useMutation: vi.fn() }));
const change = vi.fn();
const event: PlanningEvent = {
  _id: 'basar' as Id<'events'>,
  title: 'Herbstbasar',
  location: 'Ulm',
  organizerId: 'org' as Id<'users'>,
  commission: 10,
  startDate: Date.UTC(2099, 8, 19, 8),
  endDate: Date.UTC(2099, 8, 19, 11, 30),
};
const task = {
  id: 'a',
  title: 'Kasse',
  starts: event.startDate,
  ends: event.endDate,
  capacity: 4,
  taken: 1,
  counts: {},
  supplies: false,
  instructions: '',
  variants: {},
  permissions: [],
  sellers: true,
  external: false,
};
let plan: VolunteerPlan;
// Radix checkboxes in a form measure themselves
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);
beforeEach(() => {
  plan = { tasks: [task], entries: [] };
  change.mockReset().mockResolvedValue(null);
  vi.mocked(useMutation).mockReturnValue(change as unknown as ReturnType<typeof useMutation>);
  vi.mocked(useQuery).mockImplementation(((ref: unknown, args: unknown) =>
    args === 'skip'
      ? undefined
      : getFunctionName(ref) === 'volunteers.plan'
        ? plan
        : []) as typeof useQuery);
});
const anna = { _id: 'anna', name: 'Anna Beck', sellerNumber: 7 } as VendorWithCalculations;
const entry = {
  id: 'e',
  taskId: 'a',
  userId: 'anna' as Id<'users'>,
  guest: null,
  variant: null,
  confirmed: false,
  attended: false,
  released: false,
};
const showPlan = (shown = event) =>
  render(
    <MemoryRouter>
      <VolunteerPlanner event={shown} vendors={[anna]} />
    </MemoryRouter>
  );
const showSignup = (hash = '#mithelfen', shown = event) =>
  render(
    <MemoryRouter initialEntries={[`/public-events/basar${hash}`]}>
      <VolunteerSignup event={shown} />
    </MemoryRouter>
  );
const add = (what: string) => {
  fireEvent.keyDown(screen.getByRole('button', { name: 'Hinzufügen' }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: what }));
};
const create = () => screen.getByRole('button', { name: 'Helferplan erstellen' });

describe('volunteer planning', () => {
  it('generates shifts from the event logistics and skips intake and pickup for direct sales', () => {
    const labels = {
      intake: 'in',
      checkout: 'desk',
      setup: 'before',
      cafe: 'cafe',
      pickup: 'out',
      cleanup: 'after',
    };
    const dropoffStart = event.startDate - 86400000;
    const template = suggestedTasks(
      { ...event, sellerLogistics: { dropoffStart, dropoffEnd: dropoffStart + 3600000 } },
      labels
    );
    expect(template[1].starts).toBe(dropoffStart);
    expect(
      suggestedTasks({ ...event, features: { directSale: true } }, labels).map((t) => t.title)
    ).toEqual(['before', 'desk', 'cafe', 'after']);
    expect(splitTask(task, 120).map((t) => t.ends - t.starts)).toEqual([7200000, 5400000]);
    expect(copyTasks(plan, event, event)[0]).not.toHaveProperty('taken');
  });
  it('creates the whole proposal with one mutation', () => {
    plan.tasks = [];
    showPlan();
    fireEvent.click(create());
    expect(change.mock.calls[0][0].action.tasks).toHaveLength(6);
  });
  it('lets the times be changed in the proposal and says what leaves its phase (#476)', () => {
    plan.tasks = [];
    showPlan();
    expect(screen.queryByText(/Liegt nicht ganz/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Zeiten ändern: Kasse' }));
    const until = screen.getByLabelText('Ende');
    // The inputs hold the time of the browser, wherever it runs
    const at = (hour: number, minute = 0) =>
      fireEvent.change(until, {
        target: { value: toLocalValue(Date.UTC(2099, 8, 19, hour - 2, minute)) },
      });
    // Not into the pickup, which begins with the end
    at(14, 30);
    expect(screen.getByText('Liegt nicht ganz im Verkauf (10:00–13:30).')).toBeVisible();
    at(9);
    expect(screen.getByText('Das Ende muss nach dem Beginn liegen.')).toBeVisible();
    expect(create()).toBeDisabled();
    at(12);
    fireEvent.click(create());
    const saved = change.mock.calls[0][0].action.tasks;
    const desk = saved.find((shift: { title: string }) => shift.title === 'Kasse');
    expect(desk).toMatchObject({ starts: event.startDate, ends: Date.UTC(2099, 8, 19, 10) });
    expect(desk).not.toHaveProperty('phase');
  });
  it('saves only the chosen shifts, split and with the edited places', () => {
    plan.tasks = [];
    showPlan();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Alle auswählen' }));
    expect(create()).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /Kasse/ }));
    fireEvent.change(screen.getByLabelText('Schichtdauer'), { target: { value: '60' } });
    const places = screen.getByRole('spinbutton', { name: /Kasse/ });
    fireEvent.change(places, { target: { value: '0' } });
    expect(create()).toBeDisabled();
    fireEvent.change(places, { target: { value: '2' } });
    expect(screen.getByText('4 Einträge · 8 Plätze')).toBeVisible();
    fireEvent.click(create());
    expect(change.mock.calls[0][0].action.tasks.map((row: typeof task) => row.capacity)).toEqual([
      2, 2, 2, 2,
    ]);
  });
  it('blocks partial generation if a selected task exceeds the shift limit', () => {
    plan.tasks = [];
    showPlan({ ...event, endDate: event.startDate + 14 * 86400000 });
    fireEvent.change(screen.getByLabelText('Schichtdauer'), { target: { value: '60' } });
    expect(screen.getByRole('alert')).toHaveTextContent('250');
    expect(create()).toBeDisabled();
  });
  it('totals the quantities in a cake list until a custom limit is entered', () => {
    showPlan();
    add('Mitbringliste');
    fireEvent.click(screen.getByRole('button', { name: 'Kuchen' }));
    const total = screen.getByLabelText('Gesamtmenge');
    expect(total).toHaveValue(6);
    fireEvent.change(screen.getAllByLabelText('Höchstmenge')[0], { target: { value: '5' } });
    expect(total).toHaveValue(8);
    fireEvent.change(total, { target: { value: '7' } });
    fireEvent.change(screen.getAllByLabelText('Höchstmenge')[1], { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(change.mock.calls[0][0].action.tasks[0]).toMatchObject({
      title: 'Kuchen',
      capacity: 7,
      variants: { Obstkuchen: 5, Schokokuchen: 4 },
      supplies: true,
    });
  });
  it('filters by task, by free places and by helper', () => {
    plan.tasks = [task, { ...task, id: 'b', title: 'Abbau', capacity: 1 }];
    plan.entries = [entry, { ...entry, id: 'f', taskId: 'b', userId: null, guest: 'Eva' }];
    showPlan();
    expect(screen.getByRole('button', { name: /Kasse.*Anna Beck/ })).toBeVisible();
    fireEvent.change(screen.getByLabelText('Nach Aufgabe filtern'), { target: { value: 'Abbau' } });
    expect(screen.queryByRole('button', { name: /Kasse/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Nach Aufgabe filtern'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Helfer suchen'), { target: { value: 'anna' } });
    expect(screen.queryByRole('button', { name: /Abbau/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Helfer suchen'), { target: { value: '' } });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Freie Plätze' }));
    expect(screen.queryByRole('button', { name: /Abbau/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Kasse/ })).toBeVisible();
  });
  it('lists everybody who helps with their rights and tasks, filters by right and appoints', () => {
    const ben = {
      _id: 'ben',
      name: 'Ben Kurz',
      isHelper: true,
      helperPermissions: ['sale', 'intake'],
      ownPermissions: ['sale'],
      shiftPermissions: ['intake'],
    };
    plan.entries = [entry, { ...entry, id: 'f', userId: null, guest: 'Eva' }];
    render(
      <MemoryRouter>
        <VolunteerPlanner event={event} vendors={[anna, ben as VendorWithCalculations]} />
      </MemoryRouter>
    );
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Rechte in der App' }));
    const rows = () =>
      within(screen.getByRole('region', { name: 'Helfer' }))
        .getAllByText(/Anna Beck|Ben Kurz|Eva/)
        .map((el) => el.textContent);
    expect(rows()).toEqual(['Ben Kurz', 'Anna Beck', 'Eva']);
    // A guest has no account to give rights to
    expect(screen.queryByRole('button', { name: 'App-Rechte von Eva' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Nach Aufgabe filtern'), {
      target: { value: 'right:sale' },
    });
    expect(rows()).toEqual(['Ben Kurz']);
    fireEvent.click(screen.getByRole('button', { name: 'App-Rechte von Ben Kurz' }));
    expect(screen.getByText('Helfer-Rechte ändern')).toBeVisible();
    // Only the rights given in person can be changed here
    expect(screen.getByRole('checkbox', { name: /^Kasse:/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /^Warenannahme/ })).not.toBeChecked();
    expect(screen.getByText(/Durch den Helferplan zusätzlich: Warenannahme/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    fireEvent.change(screen.getByLabelText('Nach Aufgabe filtern'), { target: { value: 'Kasse' } });
    expect(rows()).toEqual(['Anna Beck', 'Eva']);
    fireEvent.click(screen.getByRole('button', { name: 'App-Rechte von Anna Beck' }));
    expect(screen.getByRole('button', { name: 'Als Helfer ernennen' })).toBeVisible();
  });
  it('gives a shift rights and releases who signed up alone', async () => {
    plan.tasks = [
      { ...task, permissions: ['sale'] },
      { ...task, id: 'b', title: 'Abbau' },
    ];
    plan.entries = [entry, { ...entry, id: 'f', taskId: 'b', confirmed: true }];
    showPlan();
    fireEvent.mouseDown(screen.getByRole('tab', { name: /^Zu prüfen/ }));
    expect(screen.queryByRole('button', { name: /Abbau/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Kasse.*Freigabe offen/ }));
    expect(screen.getByText('App-Rechte dieser Schicht: Kasse')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'App-Rechte für Anna Beck freigeben' }));
    expect(change).toHaveBeenLastCalledWith({
      eventId: 'basar',
      action: { type: 'release', id: 'e', released: true },
    });
    // One change at a time
    const again = screen.getByRole('button', { name: 'App-Rechte für Anna Beck freigeben' });
    await waitFor(() => expect(again).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Bearbeiten' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Warenannahme' }));
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(change.mock.lastCall?.[0].action.task.permissions).toEqual(['intake', 'sale']);
  });
  it('tells sellers what finished shifts save them', () => {
    const step = { id: 's', label: '', assignment: 'shifts' as const };
    showSignup('#mithelfen', {
      ...event,
      features: {
        feeGroups: [
          { ...step, commission: 5, minimum: 1 },
          { ...step, id: 't', commission: 0, minimum: 2, supplies: true },
        ],
      },
    });
    expect(
      screen.getByText(/^Ab 1 Schicht: 5 % Provision statt 10 %\. Das gilt, sobald du da warst/)
    ).toBeVisible();
    expect(screen.getByText(/^Ab 2 Mitbringlisten: 0 % Provision statt 10 %/)).toBeVisible();
  });
  it('adds a seller or somebody without an account from the same field', () => {
    showPlan();
    fireEvent.click(screen.getByRole('button', { name: /Kasse/ }));
    const search = within(screen.getByRole('dialog')).getByLabelText('Name oder Verkäufernummer');
    fireEvent.change(search, { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: /Anna Beck/ }));
    expect(change).toHaveBeenLastCalledWith({
      eventId: 'basar',
      action: { type: 'join', id: 'a', variant: undefined, seller: 'anna' },
    });
  });
  it('offers only the varieties still open for a supply list', () => {
    plan.tasks = [
      {
        ...task,
        title: 'Kuchen',
        supplies: true,
        variants: { Apfel: 1, Birne: 3 },
        counts: { Apfel: 1 },
      },
    ];
    showPlan();
    fireEvent.click(screen.getByRole('button', { name: /Kuchen/ }));
    expect(screen.queryByRole('option', { name: 'Apfel' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Name oder Verkäufernummer'), {
      target: { value: 'Eva' },
    });
    fireEvent.click(screen.getByRole('button', { name: '„Eva“ ohne Konto eintragen' }));
    expect(change).toHaveBeenCalledWith({
      eventId: 'basar',
      action: { type: 'join', id: 'a', guest: 'Eva', variant: 'Birne' },
    });
  });
  it('stays folded up until it is opened, and says what is inside', () => {
    plan.entries = [entry];
    plan.tasks = [
      task,
      { ...task, id: 'b', title: 'Abbau', starts: task.ends, ends: task.ends + 1 },
    ];
    showSignup('');
    const heading = screen.getByRole('button', {
      name: /Mithelfen.*1 Zusage von dir · .* freie Plätze/,
    });
    expect(heading).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Bei Abbau zusagen' })).toBeNull();
    fireEvent.click(heading);
    expect(screen.getByRole('button', { name: 'Bei Abbau zusagen' })).toBeVisible();
  });
  it('counts the free places of every shift, also of the own ones (#478)', () => {
    plan.tasks = [{ ...task, taken: 1 }];
    plan.entries = [entry];
    showSignup();
    expect(
      screen.getByRole('button', { name: /Mithelfen.*1 Zusage von dir · 3 freie Plätze/ })
    ).toBeVisible();
    expect(screen.getByText(/Du bist überall eingetragen/)).toBeVisible();
  });
  it('lets a seller join with one tap, without a role or another user', () => {
    showSignup();
    fireEvent.click(screen.getByRole('button', { name: 'Bei Kasse zusagen' }));
    expect(change).toHaveBeenCalledWith({
      eventId: 'basar',
      action: { type: 'join', id: 'a', variant: undefined },
    });
  });
  it('shows the own shift and offers no other one at the same time', () => {
    plan.tasks = [task, { ...task, id: 'b', title: 'Kuchentheke' }];
    plan.entries = [entry];
    showSignup();
    expect(screen.getByText('Zugesagt')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Bei Kasse austragen' })).toBeVisible();
    expect(screen.getByText('Zeitgleich mit einer deiner Schichten')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Bei Kuchentheke zusagen' })).toBeNull();
  });
  it('prints the names and a line for every free place', () => {
    plan.entries = [entry];
    const [[time, title, helpers]] = volunteerPlanRows(plan.tasks, {
      plan,
      nameOf: () => 'Anna Beck',
    });
    expect([time, title]).toEqual(['10:00–13:30', 'Kasse']);
    expect(helpers.split('\n')).toEqual(['Anna Beck', ...Array(3).fill('_'.repeat(20))]);
  });
});
