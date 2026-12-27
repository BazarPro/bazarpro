import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MyBazaar } from '../../../hooks/useMyBazaars';
import { getFunctionName } from '../../../lib/api/functions';
import { useMutation, useQuery } from '../../../lib/api/react';
import { BazaarMessages } from './BazaarMessages';

vi.mock('../../../lib/api/react', () => {
  const useQuery = vi.fn();
  return {
    useQuery,
    useOptionalQuery: useQuery,
    useMutation: vi.fn(),
    useApiClient: () => ({ documentUrl: (id: string) => `/api/documents/${id}` }),
  };
});

const BAZAAR = { event: { _id: 'e1' }, seller: true, helper: false, unread: 0 } as MyBazaar;
const PARKING = {
  _id: 'b1',
  subject: 'Parkplatz gesperrt',
  body: 'Am Bahnhof parken.',
  important: true,
  createdAt: 10,
};
const PICKUP = {
  _id: 'b2',
  subject: 'Abholung bis 16 Uhr',
  body: 'Bitte pünktlich.',
  important: false,
  createdAt: 30,
};
const markSeen = vi.fn().mockResolvedValue(undefined);

function answer(answers: Record<string, unknown>) {
  vi.mocked(useQuery).mockImplementation(((fn: never, args: unknown) =>
    args === 'skip' ? undefined : answers[getFunctionName(fn)]) as never);
}
const titles = () => screen.getAllByRole('heading').map((heading) => heading.textContent);

beforeEach(() => {
  markSeen.mockClear();
  vi.mocked(useMutation).mockReturnValue(markSeen as never);
});

describe('the messages of a bazaar', () => {
  it('puts everything the team said in one list, the newest first', () => {
    answer({
      'broadcasts.listEventBroadcasts': [PICKUP, PARKING],
      'sellerNotes.getMine': { text: 'Bitte die blaue Box mitnehmen', updatedAt: 20 },
      'eventSeller.getWelcome': 'Schön, dass du dabei bist.',
      'eventProducts.getMyRejections': [{ productId: 'p1', title: 'Roller', rejectedAt: 40 }],
    });
    render(<BazaarMessages bazaar={BAZAAR} />);
    expect(titles()).toEqual([
      'Ein Artikel nicht abgegeben',
      'Abholung bis 16 Uhr',
      'Hinweis für dich vom Team',
      'Parkplatz gesperrt',
      'Willkommen',
    ]);
    // The note and the turned down items are for this seller alone
    expect(screen.getAllByText('Nur für dich')).toHaveLength(2);
    expect(screen.getByText('Roller')).toBeInTheDocument();
    expect(screen.getByText('Wichtig')).toBeInTheDocument();
  });

  it('clears the marker of this bazaar and keeps the unread messages marked as new', async () => {
    const messages = { 'broadcasts.listEventBroadcasts': [PICKUP, PARKING] };
    answer({ ...messages, 'broadcasts.getMyUnreadMessages': { e1: { count: 1, since: 30 } } });
    const { rerender } = render(<BazaarMessages bazaar={BAZAAR} />);
    await waitFor(() => expect(markSeen).toHaveBeenCalledWith({ area: 'messages', eventId: 'e1' }));
    answer({ ...messages, 'broadcasts.getMyUnreadMessages': {} });
    rerender(<BazaarMessages bazaar={BAZAAR} />);
    expect(screen.getAllByText('Neu')).toHaveLength(1);
    expect(screen.getByText('Abholung bis 16 Uhr').parentElement).toHaveTextContent('Neu');
  });

  it('says first that somebody was excluded, and why', () => {
    answer({ 'broadcasts.listEventBroadcasts': [PICKUP] });
    const exclusion = { excludedAt: 5, reason: 'Nichts abgeholt' };
    render(<BazaarMessages bazaar={{ ...BAZAAR, seller: false, exclusion }} />);
    expect(titles()[1]).toBe('Abholung bis 16 Uhr');
    expect(screen.getByText('Begründung: Nichts abgeholt')).toBeInTheDocument();
  });

  it('is an empty mailbox before the first message', () => {
    answer({ 'broadcasts.listEventBroadcasts': [] });
    render(<BazaarMessages bazaar={BAZAAR} />);
    expect(screen.getByText('Noch keine Nachrichten')).toBeInTheDocument();
  });
});
