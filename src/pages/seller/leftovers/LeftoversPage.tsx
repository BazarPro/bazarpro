import { useMemo } from 'react';
import { PackageOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '../../../components/ui/button';
import { EmptyState } from '../../../components/ui/empty-state';
import { Label } from '../../../components/ui/label';
import { PageSkeleton } from '../../../components/ui/loading';
import { NativeSelect } from '../../../components/ui/native-select';
import { PageHeader } from '../../../components/ui/page-header';
import { api } from '../../../lib/api/functions';
import { useQuery } from '../../../lib/api/react';
import { leftoverEvents } from '../../../lib/donations';
import { settlementEndsAt } from '../../../lib/settlementTime';
import { resolveEventFeatures } from '../../../shared/eventFeatures';
import { DonationSection } from './DonationSection';
import { PickupPassSection } from './PickupPassSection';

/**
 * What happens to a seller's unsold items at a bazaar: leave them as a donation (#423) or have
 * somebody else pick them up (#420).
 */
export function LeftoversPage() {
  const { t } = useTranslation('leftovers');
  const [params, setParams] = useSearchParams();
  const products = useQuery(api.products.getMyProducts);
  const events = useQuery(api.events.getMyRegisteredEvents, { includePast: true });
  const sales = useQuery(api.purchases.getMySales, {});
  const wanted = params.get('event');
  const choices = useMemo(() => {
    const now = Date.now();
    const settled = new Set(sales?.filter((group) => group.paid).map((group) => group.event._id));
    const open = leftoverEvents(events ?? [], products ?? [], now, settled);
    // Linked from its page before there are items: that bazaar, not silently another one
    const linked = events?.find(
      (event) => event._id === wanted && settlementEndsAt(event.endDate) > now
    );
    return linked && !open.includes(linked) ? [linked, ...open] : open;
  }, [events, products, sales, wanted]);

  if (!products || !events || !sales) return <PageSkeleton />;
  const event = choices.find((choice) => choice._id === wanted) ?? choices[0];

  if (!event) {
    return (
      <div className="page-narrow space-y-6">
        <PageHeader back="/my-products" title={t('page.title')} />
        <EmptyState icon={PackageOpen} title={t('page.none')} text={t('page.noneText')}>
          <Button asChild>
            <Link to="/my-products">{t('page.myItems')}</Link>
          </Button>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="page-narrow space-y-6 pb-20">
      <PageHeader back="/my-products" title={t('page.title')} description={t('page.text')} />
      {choices.length > 1 ? (
        <div className="space-y-1.5">
          <Label htmlFor="leftovers-event">{t('page.event')}</Label>
          <NativeSelect
            id="leftovers-event"
            value={event._id}
            onChange={(e) => setParams({ event: e.target.value }, { replace: true })}
          >
            {choices.map((choice) => (
              <option key={choice._id} value={choice._id}>
                {choice.title}
              </option>
            ))}
          </NativeSelect>
        </div>
      ) : (
        <p className="text-sm">
          <span className="text-muted-foreground">{t('page.event')}: </span>
          <span className="font-medium">{event.title}</span>
        </p>
      )}
      {resolveEventFeatures(event).donations && (
        <DonationSection key={`donate-${event._id}`} event={event} />
      )}
      <PickupPassSection key={event._id} eventId={event._id} eventTitle={event.title} />
    </div>
  );
}
