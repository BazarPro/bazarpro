import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMutation, useQuery } from '../../lib/api/react';
import { type FunctionReference } from '../../lib/api/types';
import { getFunctionName } from '../../lib/api/functions';
import type { Id } from '../../lib/api/types';
import { BroadcastDialog } from './BroadcastDialog';
import { BroadcastList } from './BroadcastList';
import { SellerBroadcasts } from './SellerBroadcasts';

vi.mock('../../lib/api/react', () => ({
  useQuery: vi.fn(),
  useMutation: vi.fn(),
  useApiClient: () => ({
    uploadDocument: async (file: File) => ({ fileId: 'f1', contentType: file.type, size: 2048 }),
    documentUrl: (id: string) => `/api/documents/${id}`,
  }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const EVENT = 'evt1' as Id<'events'>;
const send = vi.fn();
let preview: {
  recipients: number;
  left: number;
  importantLeft: number;
  withoutAddress?: number;
  withoutAccount?: number;
};

describe('BroadcastDialog', () => {
  beforeEach(() => {
    send.mockReset().mockResolvedValue(12);
    preview = { recipients: 12, left: 5, importantLeft: 1 };
    vi.mocked(useMutation).mockReturnValue(send as unknown as ReturnType<typeof useMutation>);
    vi.mocked(useQuery).mockImplementation((() => preview) as unknown as typeof useQuery);
  });

  it('sends an important message to the chosen sellers', async () => {
    const onOpenChange = vi.fn();
    render(<BroadcastDialog eventId={EVENT} open onOpenChange={onOpenChange} />);
    const submit = screen.getByRole('button', { name: 'An 12 Verkäufer senden' });
    expect(submit).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Empfänger'), { target: { value: 'pickup' } });
    fireEvent.change(screen.getByLabelText('Betreff'), { target: { value: 'Abholung' } });
    fireEvent.change(screen.getByLabelText('Nachricht'), {
      target: { value: 'Bitte bis 16 Uhr abholen.' },
    });
    fireEvent.click(screen.getByLabelText('Wichtig'));
    fireEvent.click(submit);
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith({
        eventId: EVENT,
        subject: 'Abholung',
        body: 'Bitte bis 16 Uhr abholen.',
        audience: 'pickup',
        important: true,
      })
    );
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('writes to single shifts and the cash desk team, and counts who has no address', async () => {
    preview = { recipients: 3, left: 5, importantLeft: 1, withoutAddress: 2 };
    const day = { starts: Date.UTC(2099, 8, 19, 8), ends: Date.UTC(2099, 8, 19, 10) };
    const plan = {
      tasks: [
        { id: 'a', title: 'Aufbau', taken: 2, ...day },
        { id: 'b', title: 'Abbau', taken: 1, ...day },
      ],
      entries: [],
    };
    vi.mocked(useQuery).mockImplementation(((ref: never) =>
      getFunctionName(ref) === 'volunteers.plan' ? plan : preview) as unknown as typeof useQuery);
    const tasks = ['a'];
    render(
      <BroadcastDialog
        eventId={EVENT}
        open
        onOpenChange={vi.fn()}
        initialAudience="helpers"
        initialTasks={tasks}
      />
    );
    expect(screen.getByText(/^2 Zusagen ohne E-Mail-Adresse/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /^Aufbau/ })).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: /^Abbau/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /^Kassenteam/ }));
    fireEvent.change(screen.getByLabelText('Betreff'), { target: { value: 'Treffpunkt' } });
    fireEvent.change(screen.getByLabelText('Nachricht'), {
      target: { value: 'Wir treffen uns hinten.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'An 3 Personen senden' }));
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
          audience: 'helpers',
          chosen: { tasks: ['a', 'b'], checkoutTeam: true },
        })
      )
    );
  });

  it('sends files along, shown in the preview with the recipients', async () => {
    preview = { recipients: 12, left: 5, importantLeft: 1, withoutAccount: 2 };
    render(<BroadcastDialog eventId={EVENT} open onOpenChange={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Betreff'), { target: { value: 'Lageplan' } });
    fireEvent.change(screen.getByLabelText('Nachricht'), {
      target: { value: 'Hier ist der Plan der Halle.' },
    });
    expect(screen.queryByText(/haben kein Konto/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Dateien auswählen', { selector: 'input' }), {
      target: { files: [new File(['%PDF-1.7'], 'plan.pdf', { type: 'application/pdf' })] },
    });
    // Not before the upload is through
    const submit = screen.getByRole('button', { name: 'An 12 Verkäufer senden' });
    await screen.findByLabelText('Titel der Datei 1');
    await waitFor(() => expect(submit).toBeEnabled());
    expect(screen.getByText(/2 Empfänger haben kein Konto/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Vorschau' }));
    expect(screen.getByLabelText('Betreff')).not.toBeVisible();
    expect(screen.getByText('Hier ist der Plan der Halle.', { selector: 'p' })).toBeVisible();
    expect(await screen.findByRole('button', { name: /^plan/ })).toBeVisible();

    fireEvent.click(submit);
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ attachments: [{ fileId: 'f1', title: 'plan' }] })
      )
    );
  });

  it('shows when the daily limit is used up', () => {
    preview = { recipients: 12, left: 0, importantLeft: 0 };
    render(<BroadcastDialog eventId={EVENT} open onOpenChange={vi.fn()} />);
    expect(screen.getByText('Für heute sind keine Nachrichten mehr möglich.')).toBeInTheDocument();
    expect(screen.getByLabelText('Wichtig')).toBeDisabled();
  });
});

describe('BroadcastList', () => {
  it('lists messages; the team also sees the recipients', async () => {
    vi.mocked(useQuery).mockImplementation(((query: unknown) =>
      getFunctionName(query as FunctionReference<'query'>) === 'broadcasts.listEventBroadcasts'
        ? [
            {
              _id: 'b1',
              subject: 'Parkplatz gesperrt',
              body: 'Bitte am Bahnhof parken.',
              important: true,
              createdAt: 0,
              audience: 'all',
              recipientCount: 12,
              attachments: [
                { _id: 'd1', title: 'Parkplan', contentType: 'image/webp', size: 2048 },
              ],
            },
          ]
        : undefined) as typeof useQuery);
    render(<BroadcastList eventId={EVENT} title="Gesendete Nachrichten" />);
    expect(screen.getByText('Wichtig')).toBeInTheDocument();
    expect(screen.getByText(/an 12 Verkäufer \(alle\)/)).toBeInTheDocument();
    expect(screen.getByText('Bitte am Bahnhof parken.')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /^Parkplan/ })).toHaveAttribute(
      'href',
      '/api/documents/d1'
    );
  });
});

const MESSAGES = [
  {
    _id: 'b2',
    subject: 'Abholung bis 16 Uhr',
    body: 'Bitte pünktlich.',
    important: false,
    createdAt: 2,
  },
  {
    _id: 'b1',
    subject: 'Parkplatz gesperrt',
    body: 'Am Bahnhof parken.',
    important: true,
    createdAt: 1,
  },
];

function mockQueries(results: Record<string, unknown>) {
  vi.mocked(useQuery).mockImplementation(
    ((query: unknown) =>
      results[getFunctionName(query as FunctionReference<'query'>)]) as typeof useQuery
  );
}

describe('SellerBroadcasts', () => {
  it('clears the marker of this bazaar and marks the unread messages as new', async () => {
    const markSeen = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useMutation).mockReturnValue(markSeen as unknown as ReturnType<typeof useMutation>);
    mockQueries({
      'broadcasts.getMyUnreadMessages': { [EVENT]: { count: 1, since: 2 } },
      'broadcasts.listEventBroadcasts': MESSAGES,
    });
    const { rerender } = render(<SellerBroadcasts eventId={EVENT} />);
    await waitFor(() =>
      expect(markSeen).toHaveBeenCalledWith({ area: 'messages', eventId: EVENT })
    );
    // Once seen the count drops to 0, the message stays marked as new
    mockQueries({
      'broadcasts.getMyUnreadMessages': {},
      'broadcasts.listEventBroadcasts': MESSAGES,
    });
    rerender(<SellerBroadcasts eventId={EVENT} />);
    expect(screen.getAllByText('Neu')).toHaveLength(1);
    expect(screen.getByText('Abholung bis 16 Uhr').parentElement).toHaveTextContent('Neu');
  });
});
