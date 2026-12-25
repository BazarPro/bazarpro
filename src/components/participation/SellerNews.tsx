import type { Id } from '../../lib/api/types';
import { SellerBroadcasts } from '../broadcasts/SellerBroadcasts';
import { MyRejections } from './MyRejections';
import { TeamNote } from './TeamNote';

/** What the team tells a seller, on the bazaar's page. Visitors do not load it (lazyPart). */
export function SellerNews({ eventId }: { eventId: Id<'events'> }) {
  return (
    <>
      <TeamNote eventId={eventId} />
      <MyRejections eventId={eventId} />
      <SellerBroadcasts eventId={eventId} />
    </>
  );
}
