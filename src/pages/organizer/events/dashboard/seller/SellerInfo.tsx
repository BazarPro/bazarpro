import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { helpsOnly } from '../../../../../components/helpers/volunteerNames';
import {
  HelpSection,
  ParticipationSection,
} from '../../../../../components/sellers/details/SellerSections';
import {
  mayWriteNotes,
  SellerNotesSection,
  type NoteDrafts,
} from '../../../../../components/sellers/details/SellerNotesSection';
import { Skeleton } from '../../../../../components/ui/skeleton';
import { api } from '../../../../../lib/api/functions';
import { useQueryResult } from '../../../../../lib/api/react';
import type { VendorWithCalculations } from '../../../../../lib/api/types';
import type { VolunteerPlan } from '../../../../../shared/volunteers';
import type { Inventory } from '../components/useInventory';

/** Notes, fees, rights and shifts of a seller: what is not about items or money */
export function SellerInfo({
  inventory,
  vendor,
  plan,
}: {
  inventory: Inventory;
  vendor: VendorWithCalculations;
  /** For whom may see it */
  plan?: VolunteerPlan;
}) {
  const { t } = useTranslation('organizer');
  const { eventId, event, vendors } = inventory;
  const notes = useQueryResult(api.sellerNotes.listForEvent, { eventId });
  const [drafts, setDrafts] = useState<NoteDrafts>({});
  const onlyHelps = helpsOnly(vendor);
  const card = 'rounded-xl border bg-card shadow-xs';
  if (!event || !vendors) return <Skeleton className="h-40 w-full" />;
  return (
    <div
      className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-1"
      aria-label={t('sellerDetails.info')}
    >
      {/* Not without what is there already: a new text must not hide it */}
      {!onlyHelps && notes.value && (
        <SellerNotesSection
          className={card}
          eventId={eventId}
          canWrite={mayWriteNotes(inventory.access.can)}
          vendor={vendor}
          notes={notes.value.find((entry) => entry.sellerId === vendor._id)}
          drafts={drafts}
          onDraft={(audience, draft) => setDrafts((all) => ({ ...all, [audience]: draft }))}
        />
      )}
      <ParticipationSection
        className={card}
        vendor={vendor}
        isOwner={event.organizerId === vendor._id}
      />
      {plan && plan.tasks.length > 0 && (
        <HelpSection
          className={card}
          vendor={vendor}
          plan={plan}
          vendors={vendors}
          ownerId={event.organizerId}
          path={`/events/view/${eventId}/volunteers`}
        />
      )}
    </div>
  );
}
