import { Archive, CalendarPlus, Coins, Eye, Mail, Settings2, Share2 } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { BroadcastDialog } from '../../../../../components/broadcasts/BroadcastDialog';
import { spotsLeft } from '../../../../../components/participation/registrationText';
import { Button } from '../../../../../components/ui/button';
import { LinkList, LinkRow } from '../../../../../components/ui/link-list';
import { Skeleton } from '../../../../../components/ui/skeleton';
import { Switch } from '../../../../../components/ui/switch';
import { useChange } from '../../../../../hooks/useChange';
import { useShareEvent } from '../../../../../hooks/useShareEvent';
import { dateLocale } from '../../../../../i18n/format';
import { api } from '../../../../../lib/api/functions';
import { useMutation, useOptionalQuery } from '../../../../../lib/api/react';
import type { Doc, EventOverview, Id } from '../../../../../lib/api/types';
import { formatDateTimeDE, formatPrice } from '../../../../../lib/utils';
import {
  getItemRegistrationState,
  getRegistrationState,
  resolveEventFeatures,
} from '../../../../../shared/eventFeatures';

const count = (value: number) => value.toLocaleString(dateLocale());

/** Whether sellers get in, with the switch for it, and the public page next to it */
export function RegistrationCard({
  event,
  now,
  overview,
}: {
  event: Doc<'events'>;
  now: number;
  overview: EventOverview;
}) {
  const { t } = useTranslation(['organizer', 'common']);
  const id = useId();
  const setOpen = useMutation(api.events.setRegistrationOpen);
  const { run, busy } = useChange();
  const share = useShareEvent(event._id, event.title);
  const state = getRegistrationState(event, now);
  const left = spotsLeft(event);
  const applies = resolveEventFeatures(event).applications;
  const detail = state.open
    ? left === 0 && !applies
      ? t('registrationPanel.full')
      : t('registrationPanel.until', { time: formatDateTimeDE(state.closesAt) })
    : state.reason === 'notYet'
      ? t('registrationPanel.opensAt', { time: formatDateTimeDE(state.opensAt) })
      : t(
          state.reason === 'items'
            ? 'registrationPanel.itemsClosed'
            : 'registrationPanel.invitationOnly'
        );
  const change = (open: boolean) =>
    run(async () => {
      await setOpen({ eventId: event._id, open });
      toast.success(
        t(
          !open
            ? 'registrationPanel.closedToast'
            : !getItemRegistrationState(event, now).open
              ? 'registrationPanel.openedWithItemsToast'
              : 'registrationPanel.openedToast'
        )
      );
    });
  const places =
    overview.places === undefined
      ? t('team.sellers', { count: overview.sellers })
      : t('registrationCard.places', {
          taken: count(overview.placesTaken ?? 0),
          total: count(overview.places),
        });
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="rounded-2xl bg-secondary/60 p-5 dark:bg-card"
      data-testid="registration-card"
    >
      <h2 id={`${id}-title`} className="mb-3 text-xl font-extrabold">
        {t('registrationPanel.title')}
      </h2>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="cursor-pointer font-semibold leading-snug">
            {t(applies ? 'registrationCard.applying' : 'registrationCard.joining')}
          </label>
          <p id={`${id}-detail`} className="text-sm text-muted-foreground">
            {detail}
          </p>
        </div>
        <Switch
          id={id}
          aria-describedby={`${id}-detail`}
          checked={state.open}
          disabled={busy}
          onCheckedChange={(open) => void change(open === true)}
        />
      </div>
      <ul className="mt-4 divide-y border-y border-foreground/10 text-sm">
        <Fact to={`/events/view/${event._id}/sellers`}>{places}</Fact>
        <Fact to={`/events/view/${event._id}/products`}>
          {t('dashboard.steps.intakeText', { count: overview.items.total })}
        </Fact>
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <Link to={`/public-events/${event._id}`} state={{ from: `/events/view/${event._id}` }}>
            <Eye /> {t('registrationCard.page')}
          </Link>
        </Button>
        <Button variant="outline" size="sm" onClick={() => void share()}>
          <Share2 /> {t('common:share')}
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link to={`/events/view/${event._id}/settings`}>
            <Settings2 /> {t('registrationCard.settings')}
          </Link>
        </Button>
      </div>
    </section>
  );
}

function Fact({ to, children }: { to: string; children: ReactNode }) {
  return (
    <li>
      <Link
        to={to}
        className="block rounded-sm py-2 font-semibold underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        {children}
      </Link>
    </li>
  );
}

/** What each register (or, without any, each person) took, with the way to the live figures */
export function RegistersCard({ eventId }: { eventId: Id<'events'> }) {
  const { t } = useTranslation('organizer');
  // Optional: when the team takes the right away, the answer may be faster than the overview
  const summary = useOptionalQuery(api.cashRegisters.getSummary, { eventId });
  const cashiers = useOptionalQuery(
    api.insights.getCashiers,
    summary && summary.registers.length === 0 ? { eventId } : 'skip'
  );
  const base = `/events/view/${eventId}`;
  // With what was booked on none, so the sum is the one in the band
  const loose = summary?.unassigned;
  const rows = summary?.registers.length
    ? [
        ...summary.registers,
        ...(loose && loose.cash + loose.card > 0.005
          ? [{ ...loose, _id: 'none', name: t('registers.unassigned'), shifts: [] }]
          : []),
      ].map((register) => ({
        id: register._id as string,
        name: register.name,
        text: register.shifts[0]?.endedAt === undefined ? register.shifts[0]?.name : undefined,
        cash: register.cash,
        card: register.card,
        to: `${base}/live`,
      }))
    : cashiers &&
      [...cashiers.cashiers, ...(cashiers.unassigned ? [cashiers.unassigned] : [])].map(
        (cashier) => ({
          id: cashier.userId ?? 'unknown',
          name: cashier.userId ? (cashier.name ?? t('cashiers.unnamed')) : t('cashiers.unassigned'),
          text: undefined,
          cash: cashier.cash,
          card: cashier.card,
          to: `${base}/live`,
        })
      );
  return (
    <section aria-labelledby="overview-registers" data-testid="overview-registers">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 id="overview-registers" className="text-xl font-extrabold">
          {t(summary?.registers.length === 0 ? 'cashiers.title' : 'registers.title')}
        </h2>
        <Link
          to={`${base}/live`}
          className="font-semibold text-primary underline-offset-4 hover:underline dark:text-foreground"
        >
          {t('live.title')}
        </Link>
      </div>
      {!rows ? (
        <Skeleton className="h-28 w-full" />
      ) : rows.length === 0 ? (
        <p className="border-y py-4 text-muted-foreground">{t('cashiers.none')}</p>
      ) : (
        <LinkList>
          {rows.map(({ id, name, text, cash, card, to }) => (
            <LinkRow
              key={id}
              to={to}
              title={name}
              text={[
                text,
                card > 0.005 &&
                  `${t('cashiers.cash', { amount: formatPrice(cash) })} · ${t('cashiers.card', { amount: formatPrice(card) })}`,
              ]
                .filter(Boolean)
                .join(' · ')}
              trailing={<span className="font-bold">{formatPrice(cash + card)} €</span>}
            />
          ))}
        </LinkList>
      )}
    </section>
  );
}

/** Once it is over: count the cash, keep the settlement, thank everybody, and the next bazaar */
export function ClosingCard({
  eventId,
  title,
  again,
  cash,
}: {
  eventId: Id<'events'>;
  title: string;
  /** Offers the next bazaar here; off where it is the one thing in the band */
  again: boolean;
  cash: boolean;
}) {
  const { t } = useTranslation('organizer');
  const [thanking, setThanking] = useState(false);
  const registers = useOptionalQuery(api.cashRegisters.getSummary, cash ? { eventId } : 'skip');
  // Without a register there is nothing to count yet
  const first = registers?.registers.length === 0;
  return (
    <section aria-labelledby="overview-closing">
      <h2 id="overview-closing" className="mb-2 text-xl font-extrabold">
        {t('closing.title')}
      </h2>
      <LinkList>
        {cash && (
          <>
            <LinkRow
              icon={Coins}
              title={t(first ? 'closing.countFirst' : 'closing.count')}
              text={t(first ? 'closing.countFirstText' : 'closing.countText')}
              to={`/events/view/${eventId}/cash#registers`}
            />
            <LinkRow
              icon={Archive}
              title={t('closing.export')}
              text={t('closing.exportText')}
              to={`/events/view/${eventId}/cash#export`}
            />
          </>
        )}
        <LinkRow
          icon={Mail}
          title={t('closing.thanks')}
          text={t('closing.thanksText')}
          onClick={() => setThanking(true)}
        />
        {again && (
          <LinkRow
            icon={CalendarPlus}
            title={t('dashboard.again.action')}
            text={t('dashboard.again.text')}
            to={`/events/new?from=${eventId}`}
          />
        )}
      </LinkList>
      <BroadcastDialog
        eventId={eventId}
        open={thanking}
        onOpenChange={setThanking}
        initialSubject={t('closing.subject', { event: title })}
        initialBody={t('closing.body', { event: title })}
      />
    </section>
  );
}
