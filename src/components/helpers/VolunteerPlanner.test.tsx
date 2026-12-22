import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { useQuery, useMutation } from '../../lib/api/react';
import { getFunctionName } from '../../lib/api/functions';
import type { Id } from '../../lib/api/types';
import { VolunteerPlanner } from './VolunteerPlanner';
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
  organizerId: 'org' as Id<'users'>,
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
};
let plan: VolunteerPlan;
beforeEach(() => {
  plan = { tasks: [task], entries: [], rewards: [] };
  change.mockReset().mockResolvedValue(null);
  vi.mocked(useMutation).mockReturnValue(change as unknown as ReturnType<typeof useMutation>);
  vi.mocked(useQuery).mockImplementation(((ref: unknown, args: unknown) =>
    args === 'skip'
      ? undefined
      : getFunctionName(ref) === 'volunteers.plan'
        ? plan
        : []) as typeof useQuery);
});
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
    expect(copyTasks(plan, event.startDate, event.startDate + 86400000)[0]).not.toHaveProperty(
      'taken'
    );
  });
  it('creates an entire template with one mutation', () => {
    plan.tasks = [];
    render(
      <MemoryRouter>
        <VolunteerPlanner event={event} vendors={[]} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Aus Basarzeiten erstellen' }));
    expect(change.mock.calls[0][0].action.tasks).toHaveLength(6);
  });
  it('previews the selected shifts across sections and only saves those', () => {
    plan.tasks = [];
    render(
      <MemoryRouter>
        <VolunteerPlanner event={event} vendors={[]} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('checkbox', { name: /Kuchentheke/ }));
    fireEvent.click(screen.getByText('Schichtdauer'));
    fireEvent.change(screen.getByLabelText(/Minuten pro Schicht/), { target: { value: '60' } });
    fireEvent.click(screen.getByRole('button', { name: 'Helferbonus' }));
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/events/view/basar/settings?tab=fees'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Schichten' }));
    expect(screen.getByText('8 Einträge · 34 Plätze')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Aus Basarzeiten erstellen' }));
    expect(change.mock.calls[0][0].action.tasks).toHaveLength(8);
  });
  it('keeps unsaved shifts when creating a supply list in parallel', () => {
    plan.tasks = [];
    render(
      <MemoryRouter>
        <VolunteerPlanner event={event} vendors={[]} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: /Schicht anlegen/ }));
    fireEvent.change(screen.getByLabelText('Aufgabe'), { target: { value: 'Einlass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mitbringlisten' }));
    fireEvent.click(screen.getByRole('button', { name: /Eigene Liste/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Schichten' }));
    expect(screen.getByDisplayValue('Einlass')).toBeVisible();
  });
  it('blocks partial generation if a selected task exceeds the shift limit', () => {
    plan.tasks = [];
    render(
      <MemoryRouter>
        <VolunteerPlanner
          event={{ ...event, endDate: event.startDate + 14 * 86400000 }}
          vendors={[]}
        />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByText('Schichtdauer'));
    fireEvent.change(screen.getByLabelText(/Minuten pro Schicht/), { target: { value: '60' } });
    expect(screen.getByRole('alert')).toHaveTextContent('250');
    expect(screen.getByRole('button', { name: 'Aus Basarzeiten erstellen' })).toBeDisabled();
  });
  it('applies the edited capacity to every selected shift and validates before saving', () => {
    plan.tasks = [];
    render(
      <MemoryRouter>
        <VolunteerPlanner event={event} vendors={[]} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Auswahl aufheben' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Kasse/ }));
    fireEvent.click(screen.getByText('Schichtdauer'));
    fireEvent.change(screen.getByLabelText(/Minuten pro Schicht/), { target: { value: '60' } });
    const places = screen.getByRole('spinbutton', { name: /Kasse/ });
    const create = screen.getByRole('button', { name: 'Aus Basarzeiten erstellen' });
    fireEvent.change(places, { target: { value: '0' } });
    expect(create).toBeDisabled();
    fireEvent.change(places, { target: { value: '2' } });
    expect(screen.getByText('4 Einträge · 8 Plätze')).toBeVisible();
    fireEvent.click(create);
    expect(change.mock.calls[0][0].action.tasks.map((row: typeof task) => row.capacity)).toEqual([
      2, 2, 2, 2,
    ]);
  });
  it('totals the quantities in a cake list until a custom limit is entered', () => {
    plan.tasks = [];
    render(
      <MemoryRouter>
        <VolunteerPlanner event={event} vendors={[]} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mitbringlisten' }));
    fireEvent.click(screen.getByRole('button', { name: /Kuchen/ }));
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
  it('lets a seller join without assigning a role or another user', () => {
    render(<VolunteerPlanner event={event} />);
    fireEvent.click(screen.getByText('Helferplan'));
    fireEvent.click(screen.getByText('Kasse'));
    fireEvent.click(screen.getByRole('button', { name: 'Zusagen' }));
    expect(change).toHaveBeenCalledWith({ eventId: 'basar', action: { type: 'join', id: 'a' } });
  });
  it('allows guests without an account and disables full varieties', () => {
    plan.tasks = [
      {
        ...task,
        title: 'Kuchen',
        supplies: true,
        variants: { Apfel: 1, Birne: 3 },
        counts: { Apfel: 1 },
      },
    ];
    render(
      <MemoryRouter>
        <VolunteerPlanner event={event} vendors={[]} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mitbringlisten' }));
    fireEvent.click(screen.getByText('Kuchen'));
    fireEvent.click(screen.getByLabelText('Extern ohne Konto'));
    fireEvent.change(screen.getByLabelText('Name des Gastes'), { target: { value: 'Eva' } });
    expect(screen.getByRole('option', { name: 'Apfel' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Sorte'), { target: { value: 'Birne' } });
    fireEvent.click(screen.getByRole('button', { name: 'Eintragen' }));
    expect(change).toHaveBeenCalledWith({
      eventId: 'basar',
      action: { type: 'join', id: 'a', guest: 'Eva', variant: 'Birne' },
    });
  });
});
