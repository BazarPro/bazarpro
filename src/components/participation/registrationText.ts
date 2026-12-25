import i18n from '../../i18n';
import type { Id } from '../../lib/api/types';
import { formatDateTimeDE } from '../../lib/utils';
import { formatRegion, postalRegion } from '../../shared/postalCodes';
import {
  getRegistrationState,
  resolveEventFeatures,
  type RegistrationState,
  type ItemRegistrationEvent,
} from '../../shared/eventFeatures';

/** What a bazaar tells people who think about selling there. */
export type RegistrationEvent = ItemRegistrationEvent & {
  vendorLimit?: number;
  /** Places taken; the backend sends it with a `vendorLimit` */
  sellerCount?: number;
  /** Map of the region (#304), shown with its postal codes */
  regionMapImage?: Id<'_storage'>;
};

/** Places left for sellers; undefined without a limit. */
export function spotsLeft(
  event: Pick<RegistrationEvent, 'vendorLimit' | 'sellerCount'>
): number | undefined {
  const { vendorLimit, sellerCount } = event;
  if (!vendorLimit || vendorLimit <= 0 || sellerCount === undefined) return undefined;
  return Math.max(0, vendorLimit - sellerCount);
}

/**
 * "Anmeldung geschlossen", "Anmeldung ab 14.03.2026, 10:00" or, where the team chooses,
 * "Bewerben ab …", with what that means for who has no place; nothing while it is open.
 */
function registrationClosed(
  state: RegistrationState,
  applies: boolean
): Pick<RegistrationInfo, 'blocked' | 'hint'> | undefined {
  if (state.open) return undefined;
  if (state.reason !== 'notYet') {
    return {
      blocked: i18n.t('registration.closed', { ns: 'events' }),
      hint: i18n.t('join.closedHint', { ns: 'events' }),
    };
  }
  const time = formatDateTimeDE(state.opensAt);
  return {
    blocked: i18n.t(applies ? 'registration.applyFrom' : 'registration.opensAt', {
      ns: 'events',
      time,
    }),
    hint: i18n.t(applies ? 'join.applyLaterHint' : 'join.laterHint', { ns: 'events' }),
  };
}

export interface RegistrationInfo {
  /** Why nobody joins on their own right now: closed, not open yet, or all places taken */
  blocked?: string;
  /** With `blocked`: what they can do about it */
  hint?: string;
  /** Only an invitation helps (closed or not open yet), not with all places taken */
  invitationHelps?: boolean;
  /** While open: "Anmeldung bis 14.03.2026, 18:00" */
  until?: string;
  /** While open with a seller limit: "Noch 12 von 50 Plätzen frei" */
  spots?: string;
  /**
   * They apply and the team chooses (#419), also once all places are taken: then for the
   * waiting list. "Das Team wählt die Verkäufer aus"
   */
  applies?: string;
  /**
   * Only for sellers from the region (#304): "Nur aus PLZ 89…, 7322…", or "Nur aus der
   * Region" where a map of it shows the codes (`regionCodes`)
   */
  region?: string;
  /** The codes of the region in short, for the caption of its map */
  regionCodes?: string;
}

/**
 * "Nur aus PLZ 89…, 7322…" for a bazaar of its region; undefined for everyone else. With a
 * map of the region the codes go into its caption, as the map tells more than a list.
 */
export function regionText(
  event: Pick<RegistrationEvent, 'features' | 'regionMapImage'>
): Pick<RegistrationInfo, 'region' | 'regionCodes'> {
  const region = postalRegion(event.features);
  if (!region) return {};
  const codes = i18n.t('registration.region', { ns: 'events', codes: formatRegion(region, 4) });
  return event.regionMapImage
    ? { region: i18n.t('registration.regionShort', { ns: 'events' }), regionCodes: codes }
    : { region: codes };
}

/**
 * Who joins other than through the public registration, as the backend lets them in:
 * - `team`: organizer and helpers, at any time and without taking a place
 * - `helperInvitation`: invited as helper, also without taking a place
 * - `invitation`: invited as seller, past a closed registration but not past the limit
 * - `listed`: invited too, but here without the link of the mail: like everyone else, only
 *   that they need not apply
 */
export type Admission = 'team' | 'helperInvitation' | 'invitation' | 'listed';

/**
 * The registration as sellers see it on the bazaar page, in the list and in the join
 * dialog: whether they can join, until when, and how many places are left.
 */
export function describeRegistration(
  event: RegistrationEvent,
  now: number,
  admission?: Admission
): RegistrationInfo {
  if (admission === 'team' || admission === 'helperInvitation') return {};
  const state = getRegistrationState(event, now);
  const applies = !admission && resolveEventFeatures(event).applications;
  const closed = admission === 'invitation' ? undefined : registrationClosed(state, applies);
  if (closed) return { ...closed, invitationHelps: true };
  const left = spotsLeft(event);
  if (left === 0 && !applies) {
    return {
      blocked: i18n.t('registration.full', { ns: 'events' }),
      hint: i18n.t('join.fullHint', { ns: 'events' }),
    };
  }
  return {
    until:
      admission !== 'invitation' && state.open
        ? i18n.t(applies ? 'registration.applyUntil' : 'registration.until', {
            ns: 'events',
            time: formatDateTimeDE(state.closesAt),
          })
        : undefined,
    applies: applies
      ? i18n.t(left === 0 ? 'registration.appliesFull' : 'registration.applies', { ns: 'events' })
      : undefined,
    spots:
      left === undefined || applies
        ? undefined
        : i18n.t('registration.spotsLeft', { ns: 'events', count: left, limit: event.vendorLimit }),
    // An invitation passes the region
    ...(admission === 'invitation' ? {} : regionText(event)),
  };
}
