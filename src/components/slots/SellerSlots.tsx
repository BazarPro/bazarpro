import { useEffect, useRef, useState } from 'react';
import { CalendarCheck, CalendarPlus, Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useNowPassing } from '../../hooks/useNowPassing';
import { useSlotChange } from '../../hooks/useSlotChange';
import { sharedLocale } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useMutation, useQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { downloadIcsEvent } from '../../lib/calendar';
import { formatBerlinRange } from '../../shared/berlinTime';
import { resolveEventFeatures } from '../../shared/eventFeatures';
import {
  bookable,
  slotLabel,
  type OpenSlot,
  type OwnSlotBooking,
  type ScheduledEvent,
} from '../../shared/timeSlots';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { ConfirmDialog } from '../ui/confirm-dialog';
import { SlotGrid } from './SlotGrid';
import { SLOTS_HASH } from './slotsHash';

type BookedEvent = ScheduledEvent & { _id: Id<'events'>; title: string; location: string };

/** For the drop-off and the pickup: what the seller booked and what is open to them. */
function useOwnSlots(event: BookedEvent) {
  const { timeSlots, directSale } = resolveEventFeatures(event);
  const data = useQuery(api.slots.forEvent, timeSlots ? { eventId: event._id } : 'skip');
  const now = useNowPassing(data?.slots.map((slot) => slot.end) ?? []);
  return (['dropoff', 'pickup'] as const).flatMap((purpose) => {
    const slots = (data?.slots ?? []).filter((slot) => slot.purpose === purpose);
    const booking = data?.mine.find((own) => own.purpose === purpose);
    const booked = booking && slots.find((slot) => slot._id === booking.slotId);
    const open = bookable(slots, now);
    if (!open.length && !booked) return [];
    return [{ purpose, label: slotLabel(purpose, directSale), booking, booked, open, now }];
  });
}

/** Sellers book their time for the drop-off and the pickup on the page of the bazaar. */
export function SellerSlots({ event, excluded }: { event: BookedEvent; excluded: boolean }) {
  const { t } = useTranslation('events', { keyPrefix: 'slots' });
  const own = useOwnSlots(event).filter(({ booked }) => booked || !excluded);
  const section = useRef<HTMLElement>(null);
  const { hash, key } = useLocation();
  const shown = own.length > 0;

  // Links in mails and cards lead here; the section is there only once the slots have loaded
  useEffect(() => {
    if (shown && hash === SLOTS_HASH) section.current?.scrollIntoView?.({ block: 'start' });
  }, [shown, hash, key]);
  if (!shown) return null;

  return (
    <section
      ref={section}
      aria-labelledby="own-slots"
      className="scroll-mt-24 rounded-xl border bg-card shadow-xs"
    >
      <div className="flex items-start gap-3 p-4 sm:px-5">
        <CalendarCheck className="mt-0.5 size-5 shrink-0 text-primary" />
        <div>
          <h2 id="own-slots" className="text-lg font-semibold">
            {t('ownTitle')}
          </h2>
          {!excluded && <p className="text-sm text-muted-foreground">{t('ownText')}</p>}
        </div>
      </div>
      <ul className="divide-y border-t">
        {own.map((row) => (
          <OwnSlot key={row.purpose} event={event} excluded={excluded} {...row} />
        ))}
      </ul>
    </section>
  );
}

function OwnSlot({
  event,
  excluded,
  label,
  booking,
  booked,
  open,
  now,
}: ReturnType<typeof useOwnSlots>[number] & {
  event: BookedEvent;
  excluded: boolean;
  booking?: OwnSlotBooking;
  booked?: OpenSlot;
}) {
  const { t } = useTranslation('events', { keyPrefix: 'slots' });
  const [choosing, setChoosing] = useState(false);
  const { run, busy } = useSlotChange();
  const book = useMutation(api.slots.book);
  const cancel = useMutation(api.slots.cancel);
  const purpose = t(`purpose.${label}`);
  const time = booked && formatBerlinRange(booked.start, booked.end, sharedLocale());
  const changeable = !booking?.arrived && (!booked || booked.end > now);
  const canChoose = changeable && !excluded && open.length > 0;

  const pick = async (slot: OpenSlot) => {
    if (slot._id === booked?._id) return setChoosing(false);
    const saved = await run(() => book({ eventId: event._id, slotId: slot._id }), t('saved'));
    if (saved) setChoosing(false);
  };

  return (
    <li className="space-y-3 p-4 text-sm sm:px-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <div className="flex flex-wrap items-center gap-2 font-medium">
            {purpose}
            {booked && (
              <Badge variant="success">
                <Check /> {t(booking?.arrived ? 'wasThere' : 'booked')}
              </Badge>
            )}
          </div>
          <div className={booked ? 'tabular-nums' : 'text-muted-foreground'}>
            {time ?? t('none')}
          </div>
          {label === 'pickup' && !booking?.arrived && (
            <Link
              to={`/my-products/leftovers?event=${event._id}`}
              className="mt-1 inline-block font-medium text-primary underline-offset-2 hover:underline"
            >
              {t('someoneElse')}
            </Link>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {booked && changeable && (
            <Button
              size="icon"
              variant="ghost"
              className="size-9"
              aria-label={t('calendar')}
              title={t('calendar')}
              onClick={() =>
                downloadIcsEvent({
                  title: t('calendarTitle', { purpose, event: event.title }),
                  location: event.location,
                  startDate: booked.start,
                  endDate: booked.end,
                })
              }
            >
              <CalendarPlus />
            </Button>
          )}
          {canChoose && (
            <Button
              size="sm"
              variant={booked || choosing ? 'outline' : 'default'}
              aria-expanded={choosing}
              aria-label={choosing ? undefined : t(booked ? 'changeFor' : 'chooseFor', { purpose })}
              onClick={() => setChoosing(!choosing)}
            >
              {t(choosing ? 'close' : booked ? 'change' : 'choose')}
            </Button>
          )}
          {booking && booked && changeable && (
            <ConfirmDialog
              trigger={
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  aria-label={t('cancelFor', { purpose })}
                >
                  {t('cancel')}
                </Button>
              }
              title={t('cancelTitle')}
              description={t('cancelText', { time: `${purpose}, ${time}` })}
              confirmLabel={t('cancel')}
              destructive
              onConfirm={() =>
                void run(
                  () => cancel({ eventId: event._id, bookingId: booking._id }),
                  t('cancelled')
                )
              }
            />
          )}
        </div>
      </div>
      {choosing && canChoose && (
        <>
          {open.every((slot) => slot.free === 0) && (
            <p className="text-muted-foreground">{t('allFull')}</p>
          )}
          <SlotGrid
            slots={open}
            chosenId={booked?._id}
            ownLabel={t('yours')}
            busy={busy}
            onPick={(slot) => void pick(slot)}
          />
        </>
      )}
    </li>
  );
}

/** Lines on the card of the bazaar: the booked times, else that there is one to book. */
export function SlotCardLines({
  event,
  page,
  from,
}: {
  event: BookedEvent;
  page: string;
  from: string;
}) {
  const { t } = useTranslation('events', { keyPrefix: 'slots' });
  const own = useOwnSlots(event);
  const open = own.filter(({ booked, open: free }) => !booked && free.some((s) => s.free > 0));
  return (
    <>
      {own.map(
        ({ purpose, label, booked, now }) =>
          booked &&
          booked.end > now && (
            <li key={purpose} className="flex items-start gap-2 text-muted-foreground">
              <CalendarCheck className="mt-0.5 size-4 shrink-0" />
              <span>
                <span className="font-medium text-foreground">
                  {t('cardMine', { purpose: t(`purpose.${label}`) })}:
                </span>{' '}
                {formatBerlinRange(booked.start, booked.end, sharedLocale())}
              </span>
            </li>
          )
      )}
      {open.length > 0 && (
        <li className="flex items-start gap-2">
          <CalendarCheck className="mt-0.5 size-4 shrink-0 text-primary" />
          <Link
            to={page + SLOTS_HASH}
            state={{ from }}
            className="relative z-10 font-medium text-primary hover:underline"
          >
            {t('cardOpen', {
              purposes: open.map(({ label }) => t(`purpose.${label}`)).join(', '),
            })}
          </Link>
        </li>
      )}
    </>
  );
}
