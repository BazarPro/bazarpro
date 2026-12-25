import { CircleX, Clock, Hourglass, type LucideIcon } from 'lucide-react';
import type { ApplicationStatus } from '../../lib/api/types';

/** An application without a place: sent, on the waiting list or turned down */
export type PendingStatus = Extract<ApplicationStatus, 'open' | 'waiting' | 'declined'>;

export const isPending = (status: ApplicationStatus | undefined): status is PendingStatus =>
  status === 'open' || status === 'waiting' || status === 'declined';

/** Never green: none of them is a place */
export const STATUS_LOOK: Record<
  PendingStatus,
  { icon: LucideIcon; badge: 'info' | 'warning' | 'secondary' }
> = {
  open: { icon: Clock, badge: 'info' },
  waiting: { icon: Hourglass, badge: 'warning' },
  declined: { icon: CircleX, badge: 'secondary' },
};
