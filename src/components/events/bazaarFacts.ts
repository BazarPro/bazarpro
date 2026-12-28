import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { eventCategoryNames } from '../../i18n/categories';
import type { Doc } from '../../lib/api/types';
import { whenLabel } from '../../lib/eventWhen';
import { commissionFact } from '../../lib/sellerFees';
import { formatDateRangeDE, formatPrice } from '../../lib/utils';
import { resolveEventFeatures } from '../../shared/eventFeatures';
import { eventPhase } from '../../shared/eventPhase';
import { eventFees } from '../../shared/feeGroups';
import { describeRegistration } from '../participation/registrationText';

/** Categories named before "+2" */
const KINDS = 3;

/** What a bazaar found says about itself, the same as a card and as a row of the list */
export function useBazaarFacts(event: Doc<'events'>, categories?: readonly Doc<'categories'>[]) {
  const { t } = useTranslation('events');
  const [now] = useState(() => Date.now());
  const phase = eventPhase(event, now);
  const kinds = eventCategoryNames(event.categories, categories) ?? [];
  const registration = describeRegistration(event, now);
  const { intakeFee } = eventFees(event);
  return {
    now,
    over: phase === 'ended',
    // Running, today or tomorrow: worth the yellow of "now"
    soon: whenLabel(event, now, phase === 'running', { withinDays: 1, short: true }),
    /** "Kinderkleidung · Spielzeug · +2" */
    kindLine: [
      ...kinds.slice(0, KINDS),
      ...(kinds.length > KINDS ? [`+${kinds.length - KINDS}`] : []),
    ].join(' · '),
    date: formatDateRangeDE(event.startDate, event.endDate),
    registration,
    facts: [
      commissionFact(event),
      ...(intakeFee ? [t('facts.intakeFee', { fee: formatPrice(intakeFee) })] : []),
      ...(resolveEventFeatures(event).directSale ? [t('finder.conditions.directSale')] : []),
      // Only sellers from the region: "Nur aus PLZ 89…"
      ...(registration.region && !registration.blocked ? [registration.region] : []),
    ],
  };
}
