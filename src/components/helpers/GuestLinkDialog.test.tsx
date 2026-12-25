import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMutation, useQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import type { PlanningEvent, VolunteerTask } from '../../shared/volunteers';
import { GuestLinkDialog } from './GuestLinkDialog';

vi.mock('../../lib/api/react', () => ({ useQuery: vi.fn(), useMutation: vi.fn() }));

const event = { _id: 'basar' as Id<'events'>, title: 'Herbstbasar' } as PlanningEvent;
const task = (id: string, external: boolean, year = 2099): VolunteerTask => ({
  id,
  title: id,
  starts: Date.UTC(year, 8, 19, 8),
  ends: Date.UTC(year, 8, 19, 10),
  capacity: 2,
  taken: 0,
  counts: {},
  supplies: false,
  instructions: '',
  variants: {},
  permissions: [],
  sellers: true,
  external,
});
let link: { token: string; open: boolean; live?: boolean } | null;
const setLink = vi.fn();
const save = vi.fn();
const show = (tasks: VolunteerTask[]) =>
  render(
    <GuestLinkDialog event={event} tasks={tasks} save={save} busy={false} onClose={vi.fn()} />
  );

describe('the link for helpers without an account, for the organizer', () => {
  beforeEach(() => {
    link = null;
    setLink.mockReset().mockResolvedValue(null);
    save.mockReset().mockResolvedValue(true);
    vi.mocked(useQuery).mockImplementation((() => link) as unknown as typeof useQuery);
    vi.mocked(useMutation).mockReturnValue(setLink as unknown as ReturnType<typeof useMutation>);
  });

  it('is closed at first and opens by a switch', async () => {
    show([task('Aufbau', false)]);
    expect(screen.queryByLabelText('Link zum Weitergeben')).toBeNull();
    fireEvent.click(screen.getByLabelText('Anmeldung über den Link'));
    await waitFor(() => expect(setLink).toHaveBeenCalledWith({ eventId: 'basar', open: true }));
  });

  it('releases single tasks or all that are still to come', () => {
    link = { token: 'abc', open: true, live: false };
    show([task('Aufbau', true), task('Kasse', false), task('Vorbei', false, 2020)]);
    expect(screen.getByLabelText<HTMLInputElement>('Link zum Weitergeben').value).toMatch(
      /\/volunteer\/abc$/
    );
    expect(screen.getByText('1 von 2 Aufgaben freigegeben')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/^Aufbau/));
    expect(save).toHaveBeenLastCalledWith(
      { type: 'external', ids: ['Aufbau'], external: false },
      expect.any(String)
    );
    fireEvent.click(screen.getByRole('button', { name: /^Alle/ }));
    expect(save).toHaveBeenLastCalledWith(
      { type: 'external', ids: ['Kasse'], external: true },
      expect.any(String)
    );
  });
});
