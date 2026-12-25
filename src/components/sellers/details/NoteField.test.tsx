import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Id, SellerNote } from '../../../lib/api/types';
import { NoteField, type NoteDraft } from './NoteField';

const save = vi.hoisted(() => vi.fn());
vi.mock('../../../lib/api/react', () => ({ useMutation: () => save }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const note = (text: string, version: string): SellerNote => ({
  text,
  version,
  updatedAt: Date.UTC(2026, 9, 3),
  updatedBy: 'Olga',
});

function Field({ current }: { current?: SellerNote }) {
  const [draft, setDraft] = useState<NoteDraft>();
  return (
    <NoteField
      eventId={'e1' as Id<'events'>}
      sellerId={'v1' as Id<'users'>}
      audience="team"
      title="Interne Notiz"
      readers="Nur für das Team"
      placeholder=""
      note={current}
      draft={draft}
      onDraft={setDraft}
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  save.mockResolvedValue(null);
});

describe('NoteField (#435)', () => {
  it('writes a first note', async () => {
    render(<Field />);
    fireEvent.click(screen.getByRole('button', { name: 'Interne Notiz hinzufügen' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Interne Notiz' }), {
      target: { value: 'Kiste im Nebenraum' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(save).toHaveBeenCalledWith({
      eventId: 'e1',
      sellerId: 'v1',
      audience: 'team',
      text: 'Kiste im Nebenraum',
      version: null,
    });
  });

  it('shows what somebody else wrote meanwhile and lets the writer decide', async () => {
    const { rerender } = render(<Field current={note('Alt', '1')} />);
    fireEvent.click(screen.getByRole('button', { name: 'Interne Notiz bearbeiten' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Meins' } });

    rerender(<Field current={note('Von Olga', '2')} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Von Olga');
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull();
    expect(screen.getByRole('textbox')).toHaveValue('Meins');

    fireEvent.click(screen.getByRole('button', { name: 'Meinen Text behalten' }));
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(expect.objectContaining({ text: 'Meins', version: '2' }))
    );
  });

  it('keeps the text when saving fails', async () => {
    save.mockRejectedValue(new Error('offline'));
    render(<Field current={note('Alt', '1')} />);
    fireEvent.click(screen.getByRole('button', { name: 'Interne Notiz bearbeiten' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Neu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Speichern' })).toBeEnabled());
    expect(screen.getByRole('textbox')).toHaveValue('Neu');
  });
});
