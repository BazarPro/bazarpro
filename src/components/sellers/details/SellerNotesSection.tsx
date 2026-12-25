import { Lock, Eye } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  Id,
  SellerNoteAudience,
  SellerNotes,
  VendorWithCalculations,
} from '../../../lib/api/types';
import { InfoTip } from '../../ui/info-tip';
import { DetailSection } from './DetailSection';
import { NoteField, type NoteDraft } from './NoteField';

export type NoteDrafts = { [audience in SellerNoteAudience]?: NoteDraft };

/** The two notes on the seller, apart from each other: nothing switches one to the other. */
export function SellerNotesSection({
  eventId,
  vendor,
  notes,
  drafts,
  onDraft,
}: {
  eventId: Id<'events'>;
  vendor: VendorWithCalculations;
  notes?: SellerNotes;
  drafts: NoteDrafts;
  onDraft: (audience: SellerNoteAudience, draft: NoteDraft | undefined) => void;
}) {
  const { t } = useTranslation('organizer');
  const name = vendor.firstName ?? vendor.name ?? t('settle.seller');
  return (
    <DetailSection title={t('sellerNote.title')}>
      <NoteField
        eventId={eventId}
        sellerId={vendor._id}
        audience="team"
        title={t('sellerNote.team')}
        readers={
          <>
            <Lock aria-hidden className="size-3" /> {t('sellerNote.teamAudience')}
          </>
        }
        placeholder={t('sellerNote.teamHint')}
        note={notes?.team}
        draft={drafts.team}
        onDraft={(draft) => onDraft('team', draft)}
      />
      {/* Without an account there is nobody to read it */}
      {!vendor.managedByEventId && (
        <NoteField
          eventId={eventId}
          sellerId={vendor._id}
          audience="seller"
          title={t('sellerNote.seller', { name })}
          readers={
            <>
              <Eye aria-hidden className="size-3" /> {t('sellerNote.sellerAudience', { name })}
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
