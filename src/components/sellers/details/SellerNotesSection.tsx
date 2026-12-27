import { Lock, Eye } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  Id,
  SellerNoteAudience,
  SellerNotes,
  VendorWithCalculations,
} from '../../../lib/api/types';
import type { HelperPermission } from '../../../shared/constants';
import { InfoTip } from '../../ui/info-tip';
import { DetailSection } from './DetailSection';
import { NoteField, type NoteDraft } from './NoteField';

/** The rights that go with writing notes, as backend/src/modules/seller_notes.rs checks them */
const WRITERS: HelperPermission[] = ['sellerData', 'intake', 'return', 'payout'];

export const mayWriteNotes = (can: (permission: HelperPermission) => boolean) => WRITERS.some(can);

export type NoteDrafts = { [audience in SellerNoteAudience]?: NoteDraft };

/** The two notes on the seller, apart from each other: nothing switches one to the other. */
export function SellerNotesSection({
  eventId,
  vendor,
  notes,
  drafts,
  onDraft,
  canWrite,
  className,
}: {
  eventId: Id<'events'>;
  vendor: VendorWithCalculations;
  notes?: SellerNotes;
  drafts: NoteDrafts;
  onDraft: (audience: SellerNoteAudience, draft: NoteDraft | undefined) => void;
  /** Everybody in the team reads them */
  canWrite: boolean;
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  const name = vendor.firstName ?? vendor.name ?? t('settle.seller');
  if (!canWrite && !notes?.team && !notes?.seller) return null;
  return (
    <DetailSection className={className} title={t('sellerNote.title')}>
      {(canWrite || notes?.team) && (
        <NoteField
          readOnly={!canWrite}
          eventId={eventId}
          sellerId={vendor._id}
          audience="team"
          title={t('sellerNote.team')}
          readers={
            <>
              <Lock aria-hidden className="size-3 shrink-0" /> {t('sellerNote.teamAudience')}
            </>
          }
          placeholder={t('sellerNote.teamHint')}
          note={notes?.team}
          draft={drafts.team}
          onDraft={(draft) => onDraft('team', draft)}
        />
      )}
      {/* Without an account there is nobody to read it */}
      {!vendor.managedByEventId && (canWrite || notes?.seller) && (
        <NoteField
          readOnly={!canWrite}
          eventId={eventId}
          sellerId={vendor._id}
          audience="seller"
          title={t('sellerNote.seller', { name })}
          readers={
            <>
              <Eye aria-hidden className="size-3 shrink-0" />
              <span className="min-w-0 wrap-anywhere">
                {t('sellerNote.sellerAudience', { name })}
              </span>
              <InfoTip>{t('sellerNote.sellerInfo', { name })}</InfoTip>
            </>
          }
          placeholder={t('sellerNote.sellerHint')}
          note={notes?.seller}
          draft={drafts.seller}
          onDraft={(draft) => onDraft('seller', draft)}
        />
      )}
    </DetailSection>
  );
}
