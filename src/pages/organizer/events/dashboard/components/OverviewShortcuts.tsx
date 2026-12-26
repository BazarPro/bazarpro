import {
  Banknote,
  Calendar,
  CalendarCheck,
  ChevronRight,
  HandHelping,
  Megaphone,
  PackageCheck,
  Receipt,
  Repeat,
  Scale,
  Settings,
  ShoppingBag,
  ShoppingCart,
  UserCheck,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { api } from '../../../../../lib/api/functions';
import { useOptionalQuery } from '../../../../../lib/api/react';
import type { Id } from '../../../../../lib/api/types';
import type { FiguresPhase } from '../../../../../lib/nextSteps';
import { cn } from '../../../../../lib/utils';
import type { HelperPermission } from '../../../../../shared/constants';
import type { StoredEventFeatures } from '../../../../../shared/eventFeatures';

type Group = 'prepare' | 'day' | 'after';
type Shortcut = { icon: LucideIcon; label: string; to: string; show: boolean };

const GROUP_OF: Record<FiguresPhase, Group> = {
  prepare: 'prepare',
  intake: 'day',
  sale: 'day',
  wrapUp: 'after',
};

/** The pages of a bazaar by when they are needed (#431), without those the viewer may not use. */
export function OverviewShortcuts({
  eventId,
  phase,
  volunteerPlan,
  features,
  canLead,
  can,
}: {
  eventId: Id<'events'>;
  phase: FiguresPhase;
  volunteerPlan: boolean;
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
  const groups: Record<Group, Shortcut[]> = {
    prepare: [
      { icon: Megaphone, label: t('overview.links.promo'), to: `${base}/promo`, show: true },
      { icon: Users, label: t('overview.links.sellers'), to: `${base}/sellers`, show: true },
      {
        icon: UserCheck,
        label: t('applications.title'),
        to: `${base}/applications`,
        show: canLead && !!features?.applications,
      },
      { icon: Repeat, label: t('overview.links.regulars'), to: `${base}/regulars`, show: canLead },
      {
        icon: Calendar,
        label: t('overview.links.volunteers'),
        to: `${base}/volunteers`,
        show: canLead && volunteerPlan,
      },
      {
        icon: CalendarCheck,
        label: t('slots.title', { ns: 'events' }),
        to: `${base}/slots`,
        show: !!features?.timeSlots,
      },
      { icon: Settings, label: t('overview.links.settings'), to: `${base}/settings`, show: true },
    ],
    day: [
      {
        icon: PackageCheck,
        label: t('overview.links.intake'),
        to: `${base}/products?tab=announced`,
        show: can('intake'),
      },
      {
        icon: ShoppingBag,
        label: t('menu.reservations', { ns: 'common' }),
        to: `${base}/reservations`,
        show: !!features?.reservations,
      },
      {
        icon: ShoppingCart,
        label: t('overview.links.checkout'),
        to: `${base}/checkout`,
        show: can('sale'),
      },
      {
        icon: Receipt,
        label: t('overview.links.receipts'),
        to: `${base}/receipts`,
        show: can('sale') || can('cashSummary'),
      },
    ],
    after: [
      {
        icon: HandHelping,
        label: t('overview.links.returns'),
        to: `${base}/products?tab=available`,
        show: can('return'),
      },
      {
        icon: Wallet,
        label: t('overview.links.settle'),
        to: `${base}/sellers?filter=open`,
        show: can('payout'),
      },
      {
        icon: Banknote,
        label: t('overview.links.cash'),
        to: `${base}/cash`,
        show: can('cashSummary'),
      },
      {
        icon: Scale,
        label: t('overview.links.compare'),
        to: `${base}/cash#compare`,
        show: !!earlier?.length,
      },
    ],
  };

  return (
    <nav aria-labelledby="overview-shortcuts" className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 id="overview-shortcuts" className="mb-3 text-base font-bold">
        {t('overview.shortcuts')}
      </h2>
      <div className="grid gap-5 md:grid-cols-3">
        {(Object.keys(groups) as Group[]).map((group) => {
          const links = groups[group].filter((link) => link.show);
          const now = GROUP_OF[phase] === group;
          if (links.length === 0) return null;
          return (
            <div key={group} className="min-w-0">
              <h3
                className={cn(
                  'mb-1 font-sans text-sm font-semibold',
                  now ? 'text-primary' : 'text-muted-foreground'
                )}
              >
                {t(`overview.${group}`)}
                {now && ` · ${t('overview.now')}`}
              </h3>
              <ul>
                {links.map(({ icon: Icon, label, to }) => (
                  <li key={to}>
                    <Link
                      to={to}
                      className="group -mx-2 flex min-h-11 items-center gap-3 rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-9"
                    >
                      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 flex-1">{label}</span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground md:opacity-0 md:group-hover:opacity-100" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </nav>
  );
}
