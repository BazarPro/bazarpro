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
    render(<VolunteerPlanner event={event} vendors={[]} />);
    fireEvent.click(screen.getByText('Helferplan'));
    fireEvent.click(screen.getByRole('button', { name: 'Aus Basarzeiten erstellen' }));
    expect(change.mock.calls[0][0].action.tasks).toHaveLength(6);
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
      { ...task, supplies: true, variants: { Apfel: 1, Birne: 3 }, counts: { Apfel: 1 } },
    ];
    render(<VolunteerPlanner event={event} vendors={[]} />);
    fireEvent.click(screen.getByText('Helferplan'));
    fireEvent.click(screen.getByText('Kasse'));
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
