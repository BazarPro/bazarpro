import { useState } from 'react';
import { Copy, DoorOpen, ExternalLink, Package, Plus, Truck, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useEventAccess } from '../../hooks/useEventAccess';
import { useNowPassing } from '../../hooks/useNowPassing';
import { sharedLocale } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import type { Doc } from '../../lib/api/types';
import { publication } from '../../lib/publication';
import { toAbsoluteUrl } from '../../lib/seo';
import { cn } from '../../lib/utils';
import { resolveEventFeatures } from '../../shared/eventFeatures';
import {
  shortSlotTime,
  SLOT_PURPOSES,
  slotLabel,
  slotsByDay,
  type SlotPurpose,
  type TeamSlot,
} from '../../shared/timeSlots';
import { Meter } from '../participation/Meter';
import { Button } from '../ui/button';
import { EmptyState } from '../ui/empty-state';
import { FormSection } from '../ui/form-section';
import { PageSkeleton } from '../ui/loading';
import { Notice } from '../ui/notice';
import { PageHeader } from '../ui/page-header';
import { ShareButtons } from '../ui/shareButtons';
import { SlotCheckIn } from './SlotCheckIn';
import { SlotDialog } from './SlotDialog';
import { SlotGeneratorDialog } from './SlotGeneratorDialog';

const ICONS = { entry: DoorOpen, dropoff: Truck, pickup: Package } as const;
const NEEDS = { entry: undefined, dropoff: 'intake', pickup: 'return' } as const;

/** The time slots of a bazaar for its team: creating them, how full they are, who is here. */
export function SlotPlanner({ event }: { event: Doc<'events'> }) {
  const { t } = useTranslation('organizer', { keyPrefix: 'slots' });
  const { t: tEvents } = useTranslation('events', { keyPrefix: 'slots' });
  const access = useEventAccess(event._id);
  const slots = useQuery(api.slots.overview, { eventId: event._id });
  const now = useNowPassing([event.endDate, ...(slots?.map((slot) => slot.end) ?? [])]);
  const [openId, setOpenId] = useState<string>();
  const [creating, setCreating] = useState<SlotPurpose>();
  if (!slots) return <PageSkeleton />;

  const { directSale } = resolveEventFeatures(event);
  const label = (purpose: SlotPurpose) => tEvents(`purpose.${slotLabel(purpose, directSale)}`);
  const canManage = access.canLead;
  const open = slots.find((slot) => slot._id === openId);
  const of = (purpose: SlotPurpose) => slots.filter((slot) => slot.purpose === purpose);
  // Helpers have nothing to do with a purpose without slots
  const purposes = SLOT_PURPOSES.filter((purpose) => canManage || of(purpose).length > 0);
  const may = (purpose: SlotPurpose) => {
    const needed = NEEDS[purpose];
    return !needed || access.can(needed);
  };

  return (
    <div className="page-wide space-y-6">
      <PageHeader title={tEvents('title')} description={t('intro')} />
      {event.endDate <= now && <Notice>{t('over')}</Notice>}
      {slots.length > 0 && <SlotCheckIn eventId={event._id} directSale={directSale} />}
      {purposes.length === 0 && <EmptyState title={t('emptyTeam')} />}
      {purposes.map((purpose) => (
        <PurposeSection
          key={purpose}
          event={event}
          purpose={purpose}
          label={label(purpose)}
          slots={of(purpose)}
          now={now}
          canManage={canManage}
          onOpen={setOpenId}
          onCreate={() => setCreating(purpose)}
        />
      ))}

      {open && (
        <SlotDialog
          eventId={event._id}
          slot={open}
          title={label(open.purpose)}
          canManage={canManage}
          seesNames={may(open.purpose)}
          now={now}
          onClose={() => setOpenId(undefined)}
        />
      )}
      {creating && (
        <SlotGeneratorDialog
          event={event}
          purpose={creating}
          title={t('createFor', { purpose: label(creating) })}
          existing={of(creating)}
          onClose={() => setCreating(undefined)}
        />
      )}
    </div>
  );
}

function PurposeSection({
  event,
  purpose,
  label,
  slots,
  now,
  canManage,
  onOpen,
  onCreate,
}: {
  event: Doc<'events'>;
  purpose: SlotPurpose;
  label: string;
  slots: TeamSlot[];
  now: number;
  canManage: boolean;
  onOpen: (id: string) => void;
  onCreate: () => void;
}) {
  const { t } = useTranslation('organizer', { keyPrefix: 'slots' });
  const taken = slots.reduce((sum, slot) => sum + slot.taken, 0);
  const capacity = slots.reduce((sum, slot) => sum + slot.capacity, 0);

  return (
    <FormSection
      icon={ICONS[purpose]}
      title={label}
      info={t(`about.${purpose}`)}
      action={
        canManage && (
          <Button
            size="sm"
            variant={slots.length ? 'outline' : 'default'}
            aria-label={t('createFor', { purpose: label })}
            onClick={onCreate}
          >
            <Plus /> {t(slots.length ? 'more' : 'create')}
          </Button>
        )
      }
    >
      {slots.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('nobodyBooks')}</p>
      ) : (
        <>
          <div className="text-sm">
            <Meter
              icon={<Users className="size-4" />}
              taken={taken}
              limit={capacity}
              unit={t('places')}
              label={label}
              leftText={t('placesLeft', { count: capacity - taken })}
              fullText={t('allTaken')}
            />
          </div>
          {purpose === 'entry' && <EntryLink event={event} now={now} />}
          {slotsByDay(slots, sharedLocale()).map(({ day, items }) => (
            <div key={day}>
              <h3 className="mb-2 font-sans text-sm font-semibold">{day}</h3>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2">
                {items.map((slot) => (
                  <li key={slot._id}>
                    <SlotTile slot={slot} over={slot.end <= now} onOpen={() => onOpen(slot._id)} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}
    </FormSection>
  );
}

/** Time, places taken as a bar, and how many of them are here already. */
function SlotTile({ slot, over, onOpen }: { slot: TeamSlot; over: boolean; onOpen: () => void }) {
  const { t } = useTranslation('organizer', { keyPrefix: 'slots' });
  const full = slot.taken >= slot.capacity;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'w-full cursor-pointer rounded-lg border p-3 text-left text-sm outline-none transition-colors hover:border-primary hover:bg-primary/5 focus-visible:ring-[3px] focus-visible:ring-ring',
        over && 'bg-muted/50 text-muted-foreground'
      )}
    >
      <span className="block font-medium tabular-nums">{shortSlotTime(slot)}</span>
      <span className="block tabular-nums text-muted-foreground">
        {slot.taken}/{slot.capacity} {t('places')}
      </span>
      <span aria-hidden className="mt-2 block h-1.5 overflow-hidden rounded-full bg-muted">
        <span
          className={cn(
            'block h-full rounded-full',
            full ? 'bg-warning-soft-foreground' : 'bg-primary'
          )}
          style={{ width: `${Math.min(100, (slot.taken / slot.capacity) * 100)}%` }}
        />
      </span>
      {slot.arrived > 0 && (
        <span className="mt-1.5 block text-xs font-medium text-success-soft-foreground">
          {t('hereCount', { count: slot.arrived })}
        </span>
      )}
    </button>
  );
}

/** What the organizer sends to visitors: nothing else leads there for a bazaar by link. */
function EntryLink({ event, now }: { event: Doc<'events'>; now: number }) {
  const { t } = useTranslation('organizer', { keyPrefix: 'slots' });
  const { t: tEvents } = useTranslation('events', { keyPrefix: 'slots' });
  const path = `/public-events/${event._id}/entry`;
  const url = toAbsoluteUrl(path) ?? path;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t('copied'));
    } catch {
      // Not allowed: the link is there to select
    }
  };
  return (
    <div className="space-y-2 text-sm">
      <p className="font-medium">{t('link')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 basis-56 truncate rounded-md border bg-muted/50 px-3 py-2 font-mono text-xs select-all">
          {url}
        </code>
        <Button size="sm" variant="outline" onClick={() => void copy()}>
          <Copy /> {t('copy')}
        </Button>
        <ShareButtons
          url={url}
          title={`${tEvents('reserveEntry')}: ${event.title}`}
          variant="outline"
          className="h-8 px-3"
        />
        <Button asChild size="sm" variant="ghost">
          <Link to={path}>
            <ExternalLink /> {t('open')}
          </Link>
        </Button>
      </div>
      {publication(event, now) !== 'published' && (
        <p className="text-muted-foreground">{t('linkLater')}</p>
      )}
    </div>
  );
}
