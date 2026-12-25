import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { getFunctionName } from '../../../lib/api/functions';
import type { FunctionReference } from '../../../lib/api/types';
import '../../../i18n';
import { DangerZoneCard } from './DangerZoneCard';

vi.mock('../../../lib/api/react', () => ({
  useApiClient: () => ({}),
  useAuthActions: () => ({ signOut: vi.fn() }),
  useMutation: () => vi.fn(),
  useQuery: (fn: FunctionReference<'query'>) =>
    getFunctionName(fn) === 'users.viewer'
      ? { _id: 'u1' }
      : { graceDays: 30, pastOrganizedEvents: [] },
}));

it('promises 30 days only without deleting at once', () => {
  render(<DangerZoneCard />);
  fireEvent.click(screen.getByRole('button', { name: 'Konto löschen' }));
  const dialog = screen.getByRole('alertdialog');
  expect(dialog).toHaveTextContent('30 Tage lang kannst du dein Konto reaktivieren');
  expect(dialog).toHaveTextContent('öffentliche Fragen zu Artikeln unter „Jemand“');

  fireEvent.click(screen.getByLabelText(/Sofort endgültig löschen/));
  expect(dialog).not.toHaveTextContent('30 Tage');
  expect(dialog).toHaveTextContent('lässt sich danach nicht reaktivieren');
  expect(dialog).toHaveTextContent('öffentliche Fragen zu Artikeln unter „Jemand“');
});
