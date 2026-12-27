import { Navigate, useSearchParams } from 'react-router-dom';
import { PageSkeleton } from '../../../components/ui/loading';
import { api } from '../../../lib/api/functions';
import { useQuery } from '../../../lib/api/react';
import { leftoverEvents } from '../../../lib/donations';
import { myBazaarPath } from '../../../lib/myBazaarPath';

/**
 * What happens to a seller's unsold items (#420, #423) is one of the settings of the bazaar.
 * This address leads there: to the bazaar of the link, else to the one it matters at now.
 */
export function LeftoversPage() {
  const [params] = useSearchParams();
  const wanted = params.get('event');
  const products = useQuery(api.products.getMyProducts);
  const events = useQuery(api.events.getMyRegisteredEvents, { includePast: true });
  const sales = useQuery(api.purchases.getMySales, {});
  if (wanted) return <Navigate to={myBazaarPath(wanted, 'leftovers')} replace />;
  if (!products || !events || !sales) return <PageSkeleton />;

  const settled = new Set(sales.filter((group) => group.paid).map((group) => group.event._id));
  const [event] = leftoverEvents(events, products, Date.now(), settled);
  return <Navigate to={event ? myBazaarPath(event._id, 'leftovers') : '/my-bazaars'} replace />;
}
