import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { toast } from 'sonner';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api/client';
import '../../i18n';
import { ReportButton } from './ReportDialog';

const report = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api/react', () => ({
  useAuthState: () => ({ isAuthenticated: true }),
  useMutation: () => report,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

beforeEach(() => vi.clearAllMocks());

function send() {
  render(
    <MemoryRouter>
      <ReportButton targetType="product" targetId="p1" />
    </MemoryRouter>
  );
  fireEvent.click(screen.getByTestId('report-product'));
  fireEvent.click(screen.getByLabelText('Betrug oder Fälschung'));
  fireEvent.change(screen.getByLabelText('Was ist das Problem?'), {
    target: { value: 'Das ist eine Fälschung.' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Meldung senden' }));
}

const failure = (code: string) => new ApiError(400, { code, message: code });

it('closes the form when the content was reported before', async () => {
  report.mockRejectedValue(failure('report.youReported'));
  send();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(toast.info).toHaveBeenCalledWith(
    'Du hast diesen Inhalt bereits gemeldet. Wir kümmern uns darum.'
  );
  expect(toast.error).not.toHaveBeenCalled();
});

it('keeps the text when sending fails otherwise', async () => {
  report.mockRejectedValue(failure('report.tooManyOpen'));
  send();
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(screen.getByLabelText('Was ist das Problem?')).toHaveValue('Das ist eine Fälschung.');
});
