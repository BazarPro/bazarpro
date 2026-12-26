import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../lib/api/functions';
import { useMutation, useQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { HelperInvitationDialog } from './HelperInvitationDialog';

vi.mock('../../lib/api/react', () => ({ useMutation: vi.fn(), useQuery: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const calls = vi.fn();
const onSuccess = vi.fn();

function open(viewer: object) {
  vi.mocked(useQuery).mockReturnValue(viewer as never);
  vi.mocked(useMutation).mockImplementation(
    ((ref: unknown) => async (args: unknown) => calls(getFunctionName(ref as never), args)) as never
  );
  render(
    <HelperInvitationDialog
      open
      onOpenChange={vi.fn()}
      eventId={'evt1' as Id<'events'>}
      eventTitle="Herbstbasar"
      invitation="token"
      onSuccess={onSuccess}
    />
  );
}
const accept = () => fireEvent.click(screen.getByRole('button', { name: 'Ich helfe mit' }));

describe('HelperInvitationDialog (#471)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('accepts at once, without fees, conditions, phone or address', async () => {
    open({ firstName: 'Hanna', lastName: 'Huber' });
    expect(screen.getByRole('dialog', { name: 'Beim Helfen mitmachen' })).toBeInTheDocument();
    expect(screen.queryByText(/Provision|Gebühr|Verkäufernummer/)).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    accept();
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(calls.mock.calls).toEqual([
      ['eventSeller.joinEvent', { eventId: 'evt1', invitation: 'token' }],
    ]);
  });

  it('asks for a missing name first', async () => {
    open({});
    fireEvent.change(screen.getByLabelText('Vorname'), { target: { value: ' Hanna ' } });
    fireEvent.change(screen.getByLabelText('Nachname'), { target: { value: 'Huber' } });
    accept();
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(calls.mock.calls.map(([name]) => name)).toEqual([
      'users.update',
      'eventSeller.joinEvent',
    ]);
    expect(calls.mock.calls[0][1]).toEqual({ firstName: 'Hanna', lastName: 'Huber' });
  });
});
