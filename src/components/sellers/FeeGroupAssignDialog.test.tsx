import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeeGroupAssignmentResult, Id, VendorWithCalculations } from '../../lib/api/types';
import type { FeeGroup } from '../../shared/feeGroups';
import { FeeGroupAssignDialog } from './FeeGroupAssignDialog';

const state = vi.hoisted(() => ({ assign: vi.fn(), preview: undefined as unknown }));
vi.mock('../../lib/api/react', () => ({
  useMutation: () => state.assign,
  useQueryResult: (_: unknown, args: unknown) => ({
    value: args === 'skip' ? undefined : state.preview,
    loading: false,
    failed: false,
  }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const user = (id: string) => id as Id<'users'>;
const vendors = [
  { _id: 'a', name: 'Anna' },
  { _id: 'b', name: 'Ben' },
  { _id: 'c', name: 'Cem' },
] as VendorWithCalculations[];
const groups = [
  { id: 'club', label: 'Verein', commission: 5, assignment: 'manual' },
  { id: 'step', label: 'Ab 2 Schichten', commission: 0, assignment: 'shifts' },
] as FeeGroup[];
const onOpenChange = vi.fn();
const onDone = vi.fn();
const show = () =>
  render(
    <FeeGroupAssignDialog
      eventId={'e1' as Id<'events'>}
      sellerIds={vendors.map((vendor) => vendor._id)}
      vendors={vendors}
      groups={groups}
      commission={20}
      open
      onOpenChange={onOpenChange}
      onDone={onDone}
    />
  );
const choose = (value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: 'Neue Gebührengruppe' }), {
    target: { value },
  });

beforeEach(() => {
  vi.clearAllMocks();
  state.preview = {
    changed: [{ sellerId: user('a') }, { sellerId: user('b'), applies: 'Helfer' }],
    skipped: [{ sellerId: user('c'), reason: 'paidOut' }],
  } satisfies FeeGroupAssignmentResult;
});

describe('FeeGroupAssignDialog (#443)', () => {
  it('names the changes and who stays before, and what happened after', async () => {
    show();
    expect(screen.queryByRole('option', { name: /Schichten/ })).toBeNull();
    choose('club');
    expect(screen.getByText('2 Personen werden geändert')).toBeInTheDocument();
    expect(screen.getByText('Anna, Ben')).toBeInTheDocument();
    expect(screen.getByText('Helfer gilt weiter, weil günstiger')).toBeInTheDocument();
    expect(screen.getByText('Schon abgerechnet').parentElement).toHaveTextContent('Cem');

    // Ben was paid out in the meantime
    state.assign.mockResolvedValue({
      changed: [{ sellerId: 'a' }],
      skipped: [{ sellerId: 'b', reason: 'paidOut' }],
    });
    fireEvent.click(screen.getByRole('button', { name: '2 Personen ändern' }));
    expect(await screen.findByText('1 Person geändert')).toBeInTheDocument();
    expect(state.assign).toHaveBeenCalledWith({
      eventId: 'e1',
      sellerIds: ['a', 'b'],
      groupId: 'club',
    });
    expect(screen.getByText('Schon abgerechnet').parentElement).toHaveTextContent('Ben, Cem');
    fireEvent.click(screen.getByRole('button', { name: 'Fertig' }));
    expect(onDone).toHaveBeenCalled();
  });

  it('changes nothing when cancelled', async () => {
    show();
    choose('no group');
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(state.assign).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('has nothing to confirm when nobody would change', () => {
    state.preview = { changed: [], skipped: [{ sellerId: 'a', reason: 'unchanged' }] };
    show();
    choose('no group');
    expect(screen.getByText('Niemand wird geändert')).toBeInTheDocument();
    expect(screen.getByText('Schon ohne Gruppe')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Gebührengruppe zuordnen' })[0]).toBeDisabled();
  });
});
