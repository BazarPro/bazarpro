import type { TFunction } from 'i18next';
import type { InvitationListAdded } from '../../lib/api/types';

/** What an import did, for the toast: the number first, then what was different. */
export function addedText(t: TFunction<'organizer'>, added: InvitationListAdded) {
  return {
    title: t('regulars.added', { count: added.invited + added.withoutAccount }),
    description:
      [
        added.withoutAccount > 0 && t('regulars.addedWithout', { count: added.withoutAccount }),
        added.known > 0 && t('regulars.addedKnown', { count: added.known }),
        added.renumbered > 0 && t('regulars.addedRenumbered', { count: added.renumbered }),
        added.excluded > 0 && t('regulars.addedExcluded', { count: added.excluded }),
        added.withoutEmail > 0 && t('regulars.addedNoEmail', { count: added.withoutEmail }),
      ]
        .filter(Boolean)
        .join(' ') || undefined,
  };
}
