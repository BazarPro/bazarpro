import type { ComponentProps } from 'react';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import { lazyPart } from '../../lib/lazyPage';

const Box = lazyPart(() => import('./AdminModerationBox'), 'AdminModerationBox');

/** The box for admins on public pages: visitors load neither its code nor its texts. */
export function AdminModerationBox(props: ComponentProps<typeof Box>) {
  const isAdmin = useQuery(api.moderation.isViewerAdmin, {});
  return isAdmin ? <Box {...props} /> : null;
}
