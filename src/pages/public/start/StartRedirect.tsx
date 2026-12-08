import { Navigate } from 'react-router-dom';
import { PageSkeleton } from '../../../components/ui/loading';
import { api } from '../../../lib/api/functions';
import { useAuthState, useQueryResult } from '../../../lib/api/react';
import { startTarget, type StartRole } from '../../../lib/startTargets';

/**
 * `/start/organizer` and `/start/seller`: the start buttons of the marketing pages lead
 * here, and the app picks the page for the visitor once it knows the session and whether
 * registration is open. Replaces itself, so "back" returns to the marketing page.
 */
export function StartRedirect({ role }: { role: StartRole }) {
  const { isAuthenticated, isLoading } = useAuthState();
  const flags = useQueryResult(api.featureFlags.get, {});
  // A signed-in user needs no flags; visitors wait for them, a wrong guess would lock them out.
  // Flags that fail for good count as open, like useRegistrationOpen: never an error page.
  if (isLoading || (!isAuthenticated && flags.loading)) return <PageSkeleton />;
  const registrationOpen = flags.value?.['is_registration_enabled'] ?? true;
  return <Navigate to={startTarget(role, { isAuthenticated, registrationOpen })} replace />;
}
