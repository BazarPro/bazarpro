import { api } from '../lib/api/functions';
import { useOptionalQuery as useQuery } from '../lib/api/react';
import type { Id } from '../lib/api/types';
import {
  ORGANIZER_STEPS,
  organizerStepStates,
  settlementProgress,
  type OrganizerStep,
} from '../lib/nextSteps';

/**
 * The step of the bazaar that is due now (#332), for the dot in the menu. The same queries
 * as the bazaar's overview, so on the way between its pages nothing loads twice. Undefined
 * while loading, for those who do not run the bazaar and once everything is done. Errors
 * give no dot instead of breaking the page, e.g. right after the bazaar was deleted.
 */
export function useCurrentBazaarStep(eventId: Id<'events'> | undefined): OrganizerStep | undefined {
  const roles = useQuery(api.eventRoles.getMyRolesForEvent, eventId ? { eventId } : 'skip');
  const canManage = !!roles && (roles.includes('organizer') || roles.includes('coorganizer'));
  const args = eventId && canManage ? { eventId } : 'skip';
  const event = useQuery(api.events.getEvent, eventId ? { id: eventId } : 'skip');
  const products = useQuery(api.eventProducts.getProductsForEventManagement, args);
  const vendors = useQuery(api.eventRoles.getVendorsForEvent, args);
  const promo = useQuery(api.promos.getPromo, args);
  if (!event || !products || !vendors || promo === undefined) return undefined;
  const states = organizerStepStates({
    now: Date.now(),
    startDate: event.startDate,
    endDate: event.endDate,
    promoted: !!promo,
    sellers: vendors.length,
    ...settlementProgress(vendors),
    products: products.length,
    waiting: products.filter((product) => product.status === 'announced').length,
  });
  return ORGANIZER_STEPS.find((step) => states[step].current);
}
