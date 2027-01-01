import {
  Banknote,
  Box,
  CalendarCheck,
  Calendar,
  FileText,
  Flag,
  HandHeart,
  Home,
  Inbox,
  LayoutDashboard,
  LayoutGrid,
  Megaphone,
  Package,
  PackageCheck,
  Receipt,
  Scale,
  ScrollText,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Tags,
  ToggleRight,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useUserRole, type UserRole } from '../../context/UserRoleContext';
import { useInstanceConfig } from '../../hooks/useInstanceConfig';
import { api } from '../../lib/api/functions';
import { useOptionalQuery, useQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import type { HelperPermission } from '../../shared/constants';
import { COLLECT_WITHIN } from '../../shared/eventPhase';
import { useCurrentBazaarStep } from '../../hooks/useCurrentBazaarStep';
import type { OrganizerStep } from '../../lib/nextSteps';

export type BadgeKind = 'notifications' | 'sales' | 'reports' | 'approvals' | 'messages';

export interface NavItem {
  icon: LucideIcon;
  label: string;
  /** Shorter name in the phone's tab bar */
  tabLabel?: string;
  page: string;
  /** Pages that belong to this entry without being below its address */
  alsoActiveOn?: string[];
  badge?: number;
  badgeLabel?: BadgeKind;
  /** Also in the phone's tab bar; the rest stays behind "Menü" */
  tab?: boolean;
  onboardingId?: string;
  /** The step of the bazaar due now (#332): a yellow dot, as on the roadmap */
  current?: boolean;
}

/**
 * Everything one can navigate to, by role: the one list behind the sidebar and the phone's
 * tab bar. `roleBadges` are what waits in the other roles, for the role switch.
 */
export function useNavigation({
  role,
  isAdmin,
  eventId,
}: {
  role: UserRole;
  isAdmin: boolean;
  eventId?: Id<'events'>;
}) {
  const { t } = useTranslation(['common', 'events']);
  const { changeRole } = useUserRole();
  const { isSingle } = useInstanceConfig();
  // A self-hosted association approves nothing: its admins create the bazaars
  const pendingApprovals =
    useQuery(api.events.countPendingApprovals, isAdmin && !isSingle ? {} : 'skip') ?? 0;
  const access = useQuery(api.instance.getMyAccess, {});
  const canOrganize = access?.canOrganize ?? !isSingle;
  const adminCounts = useQuery(api.moderation.getMenuCounts, isAdmin ? {} : 'skip');
  const notices = useQuery(api.notifications.getUnreadNoticeCounts, {});
  // Helpers only see the pages the organizer allows them; shown while still loading
  const permissions = useQuery(
    api.eventRoles.getMyPermissionsForEvent,
    eventId ? { eventId } : 'skip'
  );
  const roles = useQuery(api.eventRoles.getMyRolesForEvent, eventId ? { eventId } : 'skip');
  // An entry only for who reserved something (#493)
  const reservations = useOptionalQuery(
    api.reservations.getMine,
    role === 'participant' ? {} : 'skip'
  );
  // On a phone the mailbox takes the place of the search once there is a bazaar
  const ownBazaars = useQuery(
    api.events.getMyRegisteredEvents,
    role === 'participant' ? { includePast: true } : 'skip'
  );
  // Also for the days after it, while the money and the leftovers are picked up
  const hasBazaar = !!ownBazaars?.some((event) => event.endDate > Date.now() - COLLECT_WITHIN);
  const step = useCurrentBazaarStep(role === 'organizer' ? eventId : undefined);
  const event = useQuery(
    api.events.getEvent,
    role === 'organizer' && eventId ? { id: eventId } : 'skip'
  );
  const eventEnded = !!event && event.endDate < Date.now();
  const allows = (...needed: HelperPermission[]) =>
    permissions === undefined || needed.some((p) => permissions.includes(p));

  // Without access, a remembered organizer role falls back to participant
  useEffect(() => {
    if (access && !access.canOrganize && role === 'organizer') {
      changeRole('participant');
    }
  }, [access, role, changeRole]);

  const overview: NavItem = { icon: Home, label: t('menu.overview'), page: '/' };

  const participantItems: NavItem[] = [
    { ...overview, tab: true },
    {
      icon: Inbox,
      label: t('menu.myBazaars'),
      tabLabel: t('menu.events'),
      page: '/my-bazaars',
      // Messages of the organizers, and being excluded or the answer to an application
      badge: (notices?.messages ?? 0) + (notices?.participation ?? 0),
      badgeLabel: 'notifications',
      tab: hasBazaar,
    },
    {
      icon: Package,
      label: t('menu.myProducts'),
      tabLabel: t('menu.products'),
      page: '/my-products',
      badge: notices?.products ?? 0,
      badgeLabel: 'notifications',
      tab: true,
    },
    {
      icon: Receipt,
      label: t('menu.mySales'),
      tabLabel: t('menu.sales'),
      page: '/my-sales',
      badge: notices?.sales ?? 0,
      badgeLabel: 'sales',
      tab: true,
    },
    ...(reservations?.length
      ? [{ icon: ShoppingBag, label: t('menu.myReservations'), page: '/my-reservations' }]
      : []),
    {
      icon: Search,
      label: isSingle ? t('menu.currentBazaar') : t('menu.findBazaars'),
      tabLabel: isSingle ? t('menu.events') : t('menu.find'),
      page: '/browse-events',
      tab: !hasBazaar,
      onboardingId: 'sidebar-events-search',
    },
  ];

  // Organizers choose their bazaar in the overview; its pages follow below it
  const organizerItems: NavItem[] = [
    {
      icon: LayoutGrid,
      label: t('menu.allBazaars'),
      page: '/my-events',
      badge: notices?.events ?? 0,
      badgeLabel: 'notifications',
      // On a phone the bazaar's own pages take the bar, once there is one
      tab: !eventId,
    },
  ];

  const adminItems: NavItem[] = [
    // The overview shows the admin overview in this role (src/pages/dashboard); /admin is
    // the same page under its own address
    { ...overview, alsoActiveOn: ['/admin'] },
    {
      icon: Flag,
      label: t('menu.reports'),
      page: '/admin/reports',
      badge: adminCounts?.openReports ?? 0,
      badgeLabel: 'reports',
      tab: true,
    },
    { icon: FileText, label: t('menu.content'), page: '/admin/content' },
    {
      icon: Calendar,
      label: t('menu.events'),
      page: '/admin/events',
      badge: pendingApprovals,
      badgeLabel: 'approvals',
      tab: true,
    },
    { icon: Users, label: t('menu.users'), page: '/admin/users', tab: true },
    {
      icon: Inbox,
      label: t('menu.messages'),
      page: '/admin/messages',
      badge: adminCounts?.unhandledMessages ?? 0,
      badgeLabel: 'messages',
    },
    { icon: ScrollText, label: t('menu.log'), page: '/admin/log' },
    { icon: Tags, label: t('menu.categories'), page: '/admin/categories' },
    { icon: Scale, label: t('menu.legalPages'), page: '/admin/pages' },
    { icon: ToggleRight, label: t('menu.features'), page: '/admin/features' },
    { icon: Settings, label: t('menu.settings'), page: '/admin/settings' },
  ];

  // In the order of the roadmap; Kasse gives way to Abrechnung on the phone once it is over
  const ended = step === 'settle' || (step === undefined && eventEnded);
  const at = (id: OrganizerStep) => step === id;
  const eventItems: NavItem[] = eventId
    ? [
        {
          icon: LayoutDashboard,
          label: t('menu.dashboard'),
          page: `/events/view/${eventId}`,
          tab: true,
        },
        {
          icon: Megaphone,
          label: t('menu.promo'),
          page: `/events/view/${eventId}/promo`,
          current: at('promote'),
        },
        {
          icon: Users,
          label: t('menu.participants'),
          page: `/events/view/${eventId}/sellers`,
          alsoActiveOn: [
            `/events/view/${eventId}/regulars`,
            `/events/view/${eventId}/applications`,
          ],
          current: at('sellers'),
        },
        ...(isAdmin || roles?.includes('organizer')
          ? [
              {
                icon: HandHeart,
                label: t('menu.volunteers'),
                page: `/events/view/${eventId}/volunteers`,
                current: at('helpers'),
              },
            ]
          : []),
        ...(event?.features?.timeSlots
          ? [
              {
                icon: CalendarCheck,
                label: t('events:slots.title'),
                page: `/events/view/${eventId}/slots`,
              },
            ]
          : []),
        {
          icon: Box,
          label: t('menu.products'),
          page: `/events/view/${eventId}/products`,
          // While the items come in, taking them in has this place on the phone
          tab: !(at('intake') && allows('intake')),
        },
        ...(allows('intake')
          ? [
              {
                icon: PackageCheck,
                label: t('menu.intake'),
                tabLabel: t('menu.intakeShort'),
                tab: at('intake'),
                page: `/events/view/${eventId}/intake`,
                current: at('intake'),
              },
            ]
          : []),
        ...(event?.features?.reservations
          ? [
              {
                icon: ShoppingBag,
                label: t('menu.reservations'),
                page: `/events/view/${eventId}/reservations`,
              },
            ]
          : []),
        ...(allows('sale')
          ? [
              {
                icon: ShoppingCart,
                label: t('menu.checkout'),
                page: `/events/view/${eventId}/checkout`,
                tab: !ended,
                current: at('sale'),
              },
            ]
          : []),
        // The cash page also lists the payouts and the offline sales that could not be booked
        ...(allows('cashSummary', 'sale', 'payout')
          ? [
              {
                icon: Banknote,
                label: t('menu.cash'),
                page: `/events/view/${eventId}/cash`,
                alsoActiveOn: [
                  `/events/view/${eventId}/receipts`,
                  `/events/view/${eventId}/transfers`,
                  `/events/view/${eventId}/live`,
                  `/events/view/${eventId}/settle`,
                ],
                tab: ended || !allows('sale'),
                current: at('settle'),
              },
            ]
          : []),
        {
          icon: Settings,
          label: t('menu.settings'),
          page: `/events/view/${eventId}/settings`,
          current: step === 'settings',
        },
      ]
    : [];

  const mainItems =
    role === 'organizer'
      ? organizerItems
      : role === 'administrator'
        ? adminItems
        : participantItems;

  const participantNotices =
    (notices?.products ?? 0) +
    (notices?.sales ?? 0) +
    (notices?.messages ?? 0) +
    (notices?.participation ?? 0);
  const organizerNotices = notices?.events ?? 0;

  return {
    mainItems,
    eventItems,
    tabs: [...mainItems, ...eventItems].filter((item) => item.tab),
    canOrganize,
    roleBadges: {
      participant: participantNotices,
      organizer: organizerNotices,
      administrator: pendingApprovals,
    } satisfies Record<UserRole, number>,
  };
}

/** Whether a menu entry belongs to the page shown; sub-pages count, e.g. a new item. */
export function isActivePage(item: NavItem, currentPage: string, allPages: NavItem[]): boolean {
  // The most specific entry wins: the bazaar's overview is not active on its sub-pages
  const match = ({ page, alsoActiveOn = [] }: NavItem) =>
    Math.max(
      0,
      ...[page, ...alsoActiveOn]
        .filter(
          (path) => currentPage === path || (path !== '/' && currentPage.startsWith(`${path}/`))
        )
        .map((path) => path.length)
    );
  const own = match(item);
  return own > 0 && !allPages.some((other) => match(other) > own);
}
