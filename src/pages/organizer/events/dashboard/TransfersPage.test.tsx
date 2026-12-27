import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../../../lib/api/functions';
import { useMutation, useOptionalQuery } from '../../../../lib/api/react';
import type { FilePayment, TransferFile } from '../../../../lib/api/types';
import { TransfersPage } from './TransfersPage';

vi.mock('../../../../lib/api/react', () => ({
  useOptionalQuery: vi.fn(),
  useMutation: vi.fn(),
  useAuthState: () => ({ isAuthenticated: true }),
}));
vi.mock('../../../../hooks/useEventAccess', () => ({
  useEventAccess: () => ({ isLoading: false, can: () => true }),
}));
vi.mock('../../../../context/UserRoleContext', () => ({
  useUserRole: () => ({ role: 'organizer' }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const calls: Record<string, ReturnType<typeof vi.fn>> = {};
const payment = (number: number, rest: Partial<FilePayment> = {}): FilePayment => ({
  sellerId: `u${number}` as FilePayment['sellerId'],
  sellerNumber: number,
  name: `Person ${number}`,
  amount: 10.1,
  state: 'open',
  ...rest,
});
const file = (payments: FilePayment[]): TransferFile => ({
  _id: 'f1',
  createdAt: 0,
  createdBy: 'Olga',
  messageId: 'BP1',
  total: 30.3,
  payments,
});

function show(files: TransferFile[], mayBook = true) {
  const answers: Record<string, unknown> = {
    'payouts.getOverview': {
      title: 'Kinderbasar',
      endDate: 0,
      asOf: 0,
      bankTransfer: true,
      payouts: [],
      exports: [],
      mayExport: true,
    },
    'payouts.getFiles': { files, mayBook },
  };
  vi.mocked(useOptionalQuery).mockImplementation(
    ((fn: never) => answers[getFunctionName(fn)]) as never
  );
  render(
    <MemoryRouter initialEntries={['/events/view/evt1/transfers']}>
      <Routes>
        <Route path="/events/view/:eventId/transfers" element={<TransfersPage />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.mocked(useMutation).mockImplementation(
    ((fn: never) =>
      (calls[getFunctionName(fn)] = vi.fn().mockResolvedValue({ booked: 2, changed: 0 }))) as never
  );
});

describe('files for the bank', () => {
  it('books a file, but not whose transfer came back or whose payout changed', async () => {
    show([file([payment(1), payment(2), payment(3, { payoutNow: 12 })])]);
    expect(screen.getByText('Wartet auf die Bank')).toBeInTheDocument();
    expect(screen.getByText('Bei 1 Verkäufer passt der Betrag nicht mehr')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Als verbucht markieren' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('checkbox', { name: /Person 3/ })).toBeDisabled();
    expect(dialog.getByRole('checkbox', { name: /Person 3/ })).not.toBeChecked();
    fireEvent.click(dialog.getByRole('checkbox', { name: /Person 2/ }));
    const book = vi.mocked(calls['payouts.bookFile']);
    fireEvent.click(dialog.getByRole('button', { name: '1 Überweisung verbuchen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(book).toHaveBeenCalledWith({ eventId: 'evt1', fileId: 'f1', notTransferred: ['u2'] });
  });

  it('says what became of each file', () => {
    show([
      { ...file([payment(1, { state: 'booked' })]), _id: 'a' },
      { ...file([payment(1, { state: 'booked' }), payment(2, { state: 'released' })]), _id: 'b' },
      { ...file([payment(1, { state: 'released' })]), _id: 'c' },
    ]);
    const files = within(screen.getByTestId('transfer-files')).getAllByRole('article');
    expect(files[0]).toHaveTextContent('Verbucht');
    expect(files[1]).toHaveTextContent('Teilweise verbucht');
    expect(files[2]).toHaveTextContent('Verworfen');
    expect(screen.queryByRole('button', { name: 'Als verbucht markieren' })).toBeNull();
    expect(
      within(files[0])
        .getByText(/Person 1/)
        .closest('a')
    ).toHaveAttribute('href', '/events/view/evt1/sellers/u1?view=settlement');
  });

  it('lets a helper look, but not book', () => {
    show([file([payment(1)])], false);
    expect(screen.queryByRole('button', { name: 'Als verbucht markieren' })).toBeNull();
    expect(
      screen.getByText('Verbuchen kann die Dateien nur der Veranstalter.')
    ).toBeInTheDocument();
  });

  it('leads back to the settlement and says where the files come from', () => {
    show([]);
    expect(screen.getByText('Noch keine Datei')).toBeInTheDocument();
    const way = within(screen.getByRole('navigation', { name: 'Du bist hier' }));
    expect(way.getByRole('link')).toHaveAttribute('href', '/events/view/evt1/cash');
  });
});
