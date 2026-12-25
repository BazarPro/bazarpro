import { api } from '../lib/api/functions';
import { useOptionalQuery as useQuery } from '../lib/api/react';
import type { Id } from '../lib/api/types';
import { intakeStart } from '../lib/intakeTime';
import {
  ORGANIZER_STEPS,
  organizerStepStates,
  stepFigures,
  stepsAllowed,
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
  const overview = useQuery(api.insights.getOverview, args);
  const permissions = useQuery(api.eventRoles.getMyPermissionsForEvent, args);
  const viewer = useQuery(api.users.viewer);
  if (!event || !overview || !permissions) return undefined;
  const states = organizerStepStates({
    now: Date.now(),
    startDate: event.startDate,
    endDate: event.endDate,
    intakeStarts: intakeStart(event),
    ...stepFigures(overview),
    allowed: stepsAllowed(
      !!roles?.includes('organizer') || viewer?.systemRole === 'admin',
      (permission) => permissions.includes(permission)
    ),
  });
  return ORGANIZER_STEPS.find((step) => states[step].current);
}
