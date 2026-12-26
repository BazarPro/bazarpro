import { ChevronRight, Receipt, Repeat, Scale, UserCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { api } from '../../../../../lib/api/functions';
import { useOptionalQuery } from '../../../../../lib/api/react';
import type { Id } from '../../../../../lib/api/types';
import type { FiguresPhase } from '../../../../../lib/nextSteps';
import type { HelperPermission } from '../../../../../shared/constants';
import type { StoredEventFeatures } from '../../../../../shared/eventFeatures';

/** The pages of a bazaar the menu does not have (#431), without those the viewer may not use. */
export function OverviewShortcuts({
  eventId,
  phase,
  features,
  canLead,
  can,
}: {
  eventId: Id<'events'>;
  phase: FiguresPhase;
  features?: StoredEventFeatures;
  canLead: boolean;
  can: (permission: HelperPermission) => boolean;
}) {
  const { t } = useTranslation('organizer');
  const base = `/events/view/${eventId}`;
  // Something to compare only from the first sale on, and with an earlier bazaar
  const selling = phase === 'sale' || phase === 'wrapUp';
  // Optional: rights taken away meanwhile must not take the overview down
  const earlier = useOptionalQuery(
    api.insights.getEarlierEvents,
    selling && can('cashSummary') ? { eventId } : 'skip'
  );
  const links = [
    {
      icon: UserCheck,
      label: t('applications.title'),
      to: `${base}/applications`,
      show: canLead && !!features?.applications,
    },
    { icon: Repeat, label: t('overview.links.regulars'), to: `${base}/regulars`, show: canLead },
    {
      icon: Receipt,
      label: t('overview.links.receipts'),
      to: `${base}/receipts`,
      show: can('sale') || can('cashSummary'),
    },
    {
      icon: Scale,
      label: t('overview.links.compare'),
      to: `${base}/cash#compare`,
      show: !!earlier?.length,
    },
  ].filter((link) => link.show);
  if (links.length === 0) return null;

  return (
    <nav aria-labelledby="overview-shortcuts" className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 id="overview-shortcuts" className="mb-2 text-base font-bold">
        {t('overview.shortcuts')}
      </h2>
      <ul className="grid gap-x-8 sm:grid-cols-2">
        {links.map(({ icon: Icon, label, to }) => (
          <li key={to}>
            <Link
              to={to}
              className="group -mx-2 flex min-h-11 items-center gap-3 rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">{label}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground md:opacity-0 md:group-hover:opacity-100" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
