import { BackButton } from '../../../components/navigation/BackButton';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { CalendarDays, CalendarX, MailCheck, MapPin } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { Seo } from '../../../components/seo/Seo';
import { SlotGrid } from '../../../components/slots/SlotGrid';
import { Button } from '../../../components/ui/button';
import { ErrorState } from '../../../components/ui/error-state';
import { FieldError } from '../../../components/ui/field-error';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { PageSkeleton } from '../../../components/ui/loading';
import { NativeSelect } from '../../../components/ui/native-select';
import { useNowPassing } from '../../../hooks/useNowPassing';
import { usePublicQuery } from '../../../hooks/usePublicQuery';
import { useChange } from '../../../hooks/useChange';
import { sharedLocale } from '../../../i18n/format';
import { api } from '../../../lib/api/functions';
import { useMutation, useQuery } from '../../../lib/api/react';
import type { Id } from '../../../lib/api/types';
import { formatBerlinRange } from '../../../shared/berlinTime';
import { bookable, MAX_SLOT_PERSONS, type SlotEvent } from '../../../shared/timeSlots';

/** Behind the link of the organizer: visitors reserve an entry, without an account. */
export function EntryPage() {
  const { t } = useTranslation('events', { keyPrefix: 'slots' });
  const eventId = useParams().eventId as Id<'events'>;
  const entry = usePublicQuery(api.slots.entry, { eventId });
  const now = useNowPassing(entry?.slots.map((slot) => slot.end) ?? []);
  const [sentTo, setSentTo] = useState<string>();

  if (entry === undefined) return <PageSkeleton />;
  const slots = bookable(entry?.slots ?? [], now);
  const seo = <Seo title={t('reserveEntry')} noIndex />;
  if (!entry || (slots.length === 0 && !sentTo)) {
    return (
      <>
        {seo}
        <ErrorState
          icon={CalendarX}
          title={t('entry.goneTitle')}
          description={t('entry.goneText')}
        />
      </>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-6 rounded-xl border bg-card p-5 sm:p-8">
      {seo}
      <BackButton variant="ghost" className="mb-2" fallbackPath={`/public-events/${eventId}`} />
      {sentTo ? (
        <Sent eventId={eventId} email={sentTo} onOther={() => setSentTo(undefined)} />
      ) : (
        <>
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold">{t('reserveEntry')}</h1>
            <EventFacts eventId={eventId} event={entry.event} />
            <p className="text-sm text-muted-foreground">{t('entry.text')}</p>
          </div>
          <ReserveForm eventId={eventId} slots={slots} onSent={setSentTo} />
        </>
      )}
    </div>
  );
}

function EventFacts({ eventId, event }: { eventId: Id<'events'>; event: SlotEvent }) {
  return (
    <ul className="space-y-1.5 text-sm">
      <li className="break-words text-base font-medium">
        <Link
          to={`/public-events/${eventId}`}
          className="text-primary underline-offset-2 hover:underline"
        >
          {event.title}
        </Link>
      </li>
      <li className="flex items-start gap-2">
        <CalendarDays className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        {formatBerlinRange(event.startDate, event.endDate, sharedLocale())}
      </li>
      {event.place && (
        <li className="flex items-start gap-2">
          <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 break-words">{event.place}</span>
        </li>
      )}
    </ul>
  );
}

function ReserveForm({
  eventId,
  slots,
  onSent,
}: {
  eventId: Id<'events'>;
  slots: Parameters<typeof SlotGrid>[0]['slots'];
  onSent: (email: string) => void;
}) {
  const { t } = useTranslation('events', { keyPrefix: 'slots' });
  const id = useId();
  const reserve = useMutation(api.slots.reserve);
  const viewer = useQuery(api.users.viewer);
  const { run, busy } = useChange();
  const [slotId, setSlotId] = useState<string>();
  const [places, setPlaces] = useState(1);
  const [typed, setTyped] = useState<{ name?: string; email?: string }>({});
  const [missing, setMissing] = useState(false);
  const own = [viewer?.firstName, viewer?.lastName].filter(Boolean).join(' ');
  const name = typed.name ?? (own || viewer?.name || '');
  const email = typed.email ?? viewer?.email ?? '';
  const slot = slots.find((candidate) => candidate._id === slotId);
  // Others may take the places while this form is filled in
  const tooFew = !!slot && slot.free < places;
  const allFull = slots.every((candidate) => candidate.free === 0);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!slot || tooFew) return setMissing(true);
    const address = email.trim();
    const sent = await run(() =>
      reserve({
        eventId,
        slotId: slot._id,
        name: name.trim(),
        email: address,
        places,
        locale: sharedLocale(),
      })
    );
    if (sent) onSent(address);
  };

  if (allFull) return <p className="text-sm">{t('allFull')}</p>;
  return (
    <form className="space-y-6" onSubmit={(event) => void submit(event)}>
      <div className="max-w-40 space-y-2">
        <Label htmlFor={`${id}-persons`}>{t('entry.persons')}</Label>
        <NativeSelect
          id={`${id}-persons`}
          value={places}
          onChange={(e) => setPlaces(Number(e.target.value))}
        >
          {Array.from({ length: MAX_SLOT_PERSONS }, (_, index) => (
            <option key={index} value={index + 1}>
              {index + 1}
            </option>
          ))}
        </NativeSelect>
      </div>
      <fieldset className="space-y-3" aria-describedby={`${id}-slot-error`}>
        <legend className="mb-3 text-base font-semibold">{t('entry.when')}</legend>
        <SlotGrid
          slots={slots}
          chosenId={slotId}
          places={places}
          busy={busy}
          onPick={(picked) => {
            setSlotId(picked._id);
            setMissing(false);
          }}
        />
        <div id={`${id}-slot-error`} aria-live="polite">
          {tooFew ? (
            <FieldError>{t('entry.tooFew')}</FieldError>
          ) : (
            missing && !slot && <FieldError>{t('entry.chooseFirst')}</FieldError>
          )}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${id}-name`}>{t('entry.name')}</Label>
          <Input
            id={`${id}-name`}
            required
            maxLength={100}
            autoComplete="name"
            value={name}
            onChange={(e) => setTyped({ ...typed, name: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-email`}>{t('entry.email')}</Label>
          <Input
            id={`${id}-email`}
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            value={email}
            onChange={(e) => setTyped({ ...typed, email: e.target.value })}
          />
        </div>
      </div>
      <div className="space-y-3">
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={busy}>
          {t('entry.submit')}
        </Button>
        <p className="text-xs text-muted-foreground">
          <Trans
            t={t}
            i18nKey="entry.privacy"
            components={{ privacy: <Link to="/privacy" className="underline" /> }}
          />
        </p>
      </div>
    </form>
  );
}

function Sent({
  eventId,
  email,
  onOther,
}: {
  eventId: Id<'events'>;
  email: string;
  onOther: () => void;
}) {
  const { t } = useTranslation('events', { keyPrefix: 'slots.entry' });
  const heading = useRef<HTMLHeadingElement>(null);
  // The form is gone: screen readers go on with what happened
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="space-y-4 text-center">
      <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-success-soft text-success-soft-foreground">
        <MailCheck className="size-6" aria-hidden />
      </span>
      <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold outline-none">
        {t('sentTitle')}
      </h1>
      <p className="break-words">{t('sentText', { email })}</p>
      <p className="text-sm">{t('sentAgain')}</p>
      <p className="text-sm text-muted-foreground">{t('sentHint')}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" onClick={onOther}>
          {t('other')}
        </Button>
        <Button asChild variant="outline">
          <Link to={`/public-events/${eventId}`}>{t('toBazaar')}</Link>
        </Button>
      </div>
    </div>
  );
}
