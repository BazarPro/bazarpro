import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../lib/api/functions';
import type { FunctionReference, Id } from '../../lib/api/types';
import '../../i18n';
import { ModerationActionDialog, type ModerationRequest } from './ModerationActionDialog';

const mocks = vi.hoisted(() => ({
  call: vi.fn<(name: string, args: unknown) => Promise<null>>(async () => null),
  account: undefined as unknown,
}));
vi.mock('../../lib/api/react', () => ({
  useQuery: (_: unknown, args: unknown) => (args === 'skip' ? undefined : mocks.account),
  useMutation: (fn: FunctionReference<'mutation'>) => (args: unknown) =>
    mocks.call(getFunctionName(fn), args),
}));

const REASON = 'Beleidigende Artikel';
const user = 'u1' as Id<'users'>;
const report = 'r1' as Id<'reports'>;

function open(request: ModerationRequest) {
  render(<ModerationActionDialog request={request} onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Begründung'), { target: { value: REASON } });
}

describe('ModerationActionDialog', () => {
  beforeEach(() => {
    mocks.call.mockClear();
    mocks.account = {
      productCount: 4,
      hiddenProductCount: 1,
      visibleQuestionCount: 1,
      openContentReportCount: 2,
      events: [{ hidden: false }],
    };
  });

  it('hides the content with a ban unless switched off, and says how much', async () => {
    open({ kind: 'banUser', id: user, label: 'Sabo' });
    expect(screen.getByText(/3 Artikel und 1 Frage/)).toHaveTextContent(
      'Die 2 offenen Meldungen dazu werden abgeschlossen.'
    );
    expect(screen.getByText(/Ein Basar dieses Kontos bleibt sichtbar/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Sperren' }));
    await waitFor(() =>
      expect(mocks.call).toHaveBeenCalledWith(
        'moderation.banUser',
        expect.objectContaining({ userId: user, reason: REASON, hideContent: true })
      )
    );
  });

  it('leaves the content and its reports alone when switched off', async () => {
    open({ kind: 'banUser', id: user, label: 'Sabo' });
    const message = /Text an die meldende Person/;
    fireEvent.change(screen.getByLabelText(message), { target: { value: 'Danke' } });
    fireEvent.click(screen.getByLabelText('Artikel und Fragen dieses Kontos ausblenden'));
    expect(screen.getByText('Weiter für alle sichtbar: 3 Artikel und 1 Frage.')).toBeVisible();
    // No report is closed, so there is nobody to write to
    expect(screen.queryByLabelText(message)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sperren' }));
    await waitFor(() =>
      expect(mocks.call).toHaveBeenCalledWith(
        'moderation.banUser',
        expect.objectContaining({ hideContent: false, reporterMessage: undefined })
      )
    );
  });

  it('keeps the reason for the log apart from the text to the reporter', async () => {
    open({ kind: 'resolveReport', id: report, label: 'Ski' });
    expect(screen.getByText(/Nur für das Moderationsprotokoll/)).toBeVisible();
    fireEvent.change(screen.getByLabelText(/Text an die meldende Person/), {
      target: { value: ' Danke für den Hinweis ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Abschließen' }));
    await waitFor(() =>
      expect(mocks.call).toHaveBeenCalledWith('moderation.resolveReport', {
        reportId: report,
        status: 'resolved',
        note: REASON,
        reporterMessage: 'Danke für den Hinweis',
      })
    );
  });

  it('does not ask for a text to nobody', () => {
    open({ kind: 'hideProduct', id: 'p1' as Id<'products'>, label: 'Ski' });
    expect(screen.queryByLabelText(/Text an die meldende Person/)).toBeNull();
  });
});
