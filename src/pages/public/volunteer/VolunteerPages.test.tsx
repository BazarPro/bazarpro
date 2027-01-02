import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../../lib/api/functions';
import { useMutation, useQuery } from '../../../lib/api/react';
import type { GuestTask } from '../../../shared/volunteers';
import { VolunteerConfirmPage } from './VolunteerConfirmPage';
import { VolunteerLinkPage } from './VolunteerLinkPage';

vi.mock('../../../lib/api/react', () => ({ useQuery: vi.fn(), useMutation: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
// Radix checkboxes in a form measure themselves
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);

const at = (hour: number) => Date.UTC(2099, 8, 19, hour);
const task = (id: string, from: number, until: number, more?: Partial<GuestTask>): GuestTask => ({
  id,
  title: id,
  starts: at(from),
  ends: at(until),
  supplies: false,
  free: 2,
  variants: {},
  ...more,
});
const event = { title: 'Herbstbasar', place: 'Ulm', startDate: at(8), endDate: at(16) };
let answer: unknown;
const run = vi.fn();
beforeEach(() => {
  run.mockReset().mockResolvedValue(null);
  vi.mocked(useQuery).mockImplementation((() => answer) as unknown as typeof useQuery);
  vi.mocked(useMutation).mockImplementation(
    ((ref: never) => (args: unknown) =>
      run(getFunctionName(ref), args)) as unknown as typeof useMutation
  );
});
const show = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/volunteer/:token" element={<VolunteerLinkPage />} />
        <Route path="/volunteer/confirm" element={<VolunteerConfirmPage />} />
      </Routes>
    </MemoryRouter>
  );
const box = (name: RegExp) => screen.getByRole('checkbox', { name });

describe('the link for helpers without an account', () => {
  it('blocks full and overlapping tasks and sends the choice with its variety', async () => {
    answer = {
      event,
      open: true,
      tasks: [
        task('Aufbau', 8, 10),
        task('Annahme', 9, 11),
        task('Kasse', 12, 14, { free: 0 }),
        // A supply list lies over a shift without being in its way
        task('Kuchen', 8, 16, { supplies: true, variants: { Nuss: 0, Apfel: 1, Marmor: 1 } }),
      ],
    };
    show('/volunteer/abc');
    expect(box(/^Kasse/)).toBeDisabled();
    fireEvent.click(box(/^Aufbau/));
    expect(box(/^Annahme/)).toBeDisabled();
    fireEvent.click(box(/Kuchen/));
    const variety = screen.getByRole('combobox');
    expect(within(variety).queryByText(/Nuss/)).toBeNull();
    fireEvent.change(variety, { target: { value: 'Marmor' } });
    fireEvent.change(screen.getByLabelText('Vor- und Nachname'), { target: { value: ' Eva ' } });
    fireEvent.change(screen.getByLabelText('E-Mail-Adresse'), {
      target: { value: 'eva@example.org' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Für 2 Aufgaben zusagen' }));
    const heading = await screen.findByRole('heading', { name: 'Schau in dein Postfach' });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(run).toHaveBeenCalledWith(
      'volunteerGuests.signUp',
      expect.objectContaining({
        token: 'abc',
        name: 'Eva',
        email: 'eva@example.org',
        wishes: [
          { task: 'Aufbau', variant: undefined },
          { task: 'Kuchen', variant: 'Marmor' },
        ],
      })
    );
  });

  it('says when it is unknown, closed or everything is taken', () => {
    answer = null;
    const { unmount } = show('/volunteer/abc');
    expect(screen.getByText('Dieser Link gilt nicht mehr')).toBeInTheDocument();
    unmount();
    answer = { event, open: false, tasks: [] };
    const closed = show('/volunteer/abc');
    expect(screen.getByText('Gerade nicht offen')).toBeInTheDocument();
    closed.unmount();
    answer = { event, open: true, tasks: [task('Kasse', 12, 14, { free: 0 })] };
    show('/volunteer/abc');
    expect(screen.getByText('Alle Plätze sind belegt')).toBeInTheDocument();
  });
});

describe('the personal link of a helper without an account', () => {
  const mine = { event, name: 'Eva', wishes: [], entries: [], link: 'abc', contact: null };

  it('confirms by a click and names what is taken by now', async () => {
    const wish = { ...task('Kasse', 12, 14), variant: null, possible: true };
    answer = { ...mine, wishes: [wish, { ...wish, id: 'Aufbau', title: 'Aufbau' }] };
    run.mockResolvedValue({ joined: 1, missed: ['Aufbau'] });
    show('/volunteer/confirm#xyz');
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ja, ich helfe mit' }));
    expect(await screen.findByText('Danke, du bist eingetragen!')).toBeInTheDocument();
    expect(screen.getByText(/Aufbau/)).toBeInTheDocument();
    expect(run).toHaveBeenCalledWith('volunteerGuests.confirm', { token: 'xyz' });
  });

  it('withdraws after a question, but not what has begun', async () => {
    const entry = {
      ...task('Kasse', 12, 14),
      variant: null,
      instructions: '',
      confirmed: true,
      attended: false,
    };
    answer = {
      ...mine,
      entries: [entry, { ...entry, id: 'b', title: 'Aufbau', starts: 0, attended: true }],
    };
    show('/volunteer/confirm#xyz');
    expect(screen.queryByRole('button', { name: 'Aufbau absagen' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kasse absagen' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Absagen' })
    );
    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('volunteerGuests.withdraw', {
        token: 'xyz',
        entryId: 'Kasse',
      })
    );
  });
});
