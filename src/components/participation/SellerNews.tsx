import type { Id } from '../../lib/api/types';
import { SellerBroadcasts } from '../broadcasts/SellerBroadcasts';
import { WelcomeText } from '../events/WelcomeText';
import { MyRejections } from './MyRejections';
import { TeamNote } from './TeamNote';

/** What the team tells a seller, on the bazaar's page. Visitors do not load it (lazyPart). */
export function SellerNews({
  eventId,
  welcome,
}: {
  eventId: Id<'events'>;
  /** What the organizer tells new sellers (#447) */
  welcome?: string | null;
}) {
  return (
    <>
      {welcome && <WelcomeText text={welcome} />}
      <TeamNote eventId={eventId} />
      <MyRejections eventId={eventId} />
      <SellerBroadcasts eventId={eventId} />
    </>
  );
}
