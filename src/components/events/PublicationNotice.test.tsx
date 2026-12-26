import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Doc } from '../../lib/api/types';
import { PublicationNotice } from './PublicationNotice';

vi.mock('../../lib/api/react', () => ({ useMutation: () => vi.fn(), useQuery: () => undefined }));

const DAY = 24 * 3_600_000;
const waiting = {
  _id: 'e1',
  visibility: 'public',
  approvalStatus: 'pending',
  startDate: Date.now() + 30 * DAY,
  endDate: Date.now() + 31 * DAY,
} as unknown as Doc<'events'>;

it('says that the bazaar waits for its approval, not to who approves it (#490)', () => {
  const { rerender } = render(<PublicationNotice event={waiting} canLead />);
  expect(screen.getByTestId('publication-notice')).toHaveTextContent(/geprüft/);
  rerender(<PublicationNotice event={waiting} canLead reviews />);
  expect(screen.queryByTestId('publication-notice')).toBeNull();
  // Not published yet: that they still have to know
  rerender(<PublicationNotice event={{ ...waiting, heldBack: true }} canLead reviews />);
  expect(screen.getByTestId('publication-notice')).not.toHaveTextContent(/geprüft|Freigabe/);
});
