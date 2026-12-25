import { CalendarX2, LinkIcon, MailCheck, ShoppingBasket } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Checkbox } from '../../../components/ui/checkbox';
import { ErrorState } from '../../../components/ui/error-state';
import { FieldError } from '../../../components/ui/field-error';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { PageSkeleton } from '../../../components/ui/loading';
import { NativeSelect } from '../../../components/ui/native-select';
import { Notice } from '../../../components/ui/notice';
import { useNowPassing } from '../../../hooks/useNowPassing';
import { usePublicQuery } from '../../../hooks/usePublicQuery';
import { sharedLocale } from '../../../i18n/format';
import { api } from '../../../lib/api/functions';
import { useMutation } from '../../../lib/api/react';
import { getUserFacingErrorMessage } from '../../../lib/errors';
import { cn } from '../../../lib/utils';
import { byDay, taskTime, type GuestTask } from '../../../shared/volunteers';
import { GuestEventCard } from './GuestEventCard';

/** The tasks that still run when somebody can come, and are not full */
const isFree = (task: GuestTask, now: number) => task.starts > now && task.free > 0;

/**
 * Behind the link an organizer passes on: whoever wants to help picks tasks and leaves a
 * name and an address, without an account. The mail that follows confirms it.
 */
export function VolunteerLinkPage() {
  const { t } = useTranslation('events', { keyPrefix: 'volunteerLink' });
  const { token = '' } = useParams<{ token: string }>();
  const plan = usePublicQuery(api.volunteerGuests.getByLink, { token });
  const signUp = useMutation(api.volunteerGuests.signUp);
  const now = useNowPassing(plan?.tasks.map((task) => task.starts) ?? []);
  /** Chosen tasks, with the variety where there is one */
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const [sentTo, setSentTo] = useState<string>();
  const id = useId();

  if (plan === undefined) return <PageSkeleton />;
  if (!plan) {
    return <ErrorState icon={LinkIcon} title={t('goneTitle')} description={t('goneText')} />;
  }
  const { event, open } = plan;
  if (sentTo) {
    return (
      <GuestEventCard event={event} eyebrow={t('eyebrow')}>
        <Sent
          email={sentTo}
          onAgain={() => {
            setSentTo(undefined);
            setChosen({});
          }}
        />
      </GuestEventCard>
    );
  }

  const tasks = plan.tasks.filter((task) => task.starts > now);
  const picked = tasks.filter((task) => task.id in chosen && isFree(task, now));
  const varietyOf = (task: GuestTask) => {
    const left = Object.keys(task.variants).filter((variant) => task.variants[variant] > 0);
    return left.includes(chosen[task.id]) ? chosen[task.id] : left[0];
  };
  const overlaps = (task: GuestTask) =>
    !task.supplies &&
    picked.some(
      (other) =>
        other.id !== task.id &&
        !other.supplies &&
        other.starts < task.ends &&
        task.starts < other.ends
    );
  const pick = (task: GuestTask, on: boolean) => {
    setError(undefined);
    setChosen((before) => {
      const rest = Object.entries(before).filter(([id]) => id !== task.id);
      return Object.fromEntries(on ? [...rest, [task.id, '']] : rest);
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!picked.length) {
      setError(t('pickFirst'));
      return;
    }
    setSending(true);
    setError(undefined);
    try {
      const wishes = picked.map((task) => ({ task: task.id, variant: varietyOf(task) }));
      await signUp({ token, name: name.trim(), email, wishes, locale: sharedLocale() });
      setSentTo(email.trim());
    } catch (failure) {
      setError(getUserFacingErrorMessage(failure));
    } finally {
      setSending(false);
    }
  };

  if (!open || !tasks.some((task) => isFree(task, now))) {
    return (
      <GuestEventCard event={event} eyebrow={t('eyebrow')}>
        <Notice icon={CalendarX2} title={t(open ? 'fullTitle' : 'closedTitle')}>
          {t(open ? 'fullText' : 'closedText')}
        </Notice>
      </GuestEventCard>
    );
  }

  return (
    <GuestEventCard event={event} eyebrow={t('eyebrow')}>
      <form onSubmit={(e) => void submit(e)} className="space-y-6">
        <fieldset className="min-w-0 space-y-3">
          <legend className="font-semibold">{t('pick')}</legend>
          <p className="text-sm text-muted-foreground">{t('intro')}</p>
          {byDay(tasks, sharedLocale()).map(({ day, tasks }) => (
            <div key={day} className="overflow-hidden rounded-lg border">
              <h2 className="border-b bg-muted/50 px-4 py-2 font-sans text-sm font-semibold">
                {day}
              </h2>
              <ul className="divide-y">
                {tasks.map((task) => {
                  const on = picked.includes(task);
                  const blocked = !on && (!isFree(task, now) || overlaps(task));
                  const variety = varietyOf(task);
                  return (
                    <li key={task.id} className={cn(on && 'bg-primary/5 dark:bg-primary/15')}>
                      <label
                        htmlFor={`${id}-${task.id}`}
                        className={cn(
                          'flex items-center gap-3 px-4 py-3 text-sm',
                          blocked ? 'cursor-not-allowed' : 'cursor-pointer'
                        )}
                      >
                        <Checkbox
                          id={`${id}-${task.id}`}
                          className="size-5"
                          checked={on}
                          disabled={blocked}
                          onCheckedChange={(value) => pick(task, !!value)}
                        />
                        <span className={cn('min-w-0 flex-1', blocked && 'text-muted-foreground')}>
                          <span className="flex items-center gap-1.5 font-medium">
                            {task.supplies && (
                              <ShoppingBasket
                                role="img"
                                aria-label={t('supplies')}
                                className="size-4 shrink-0 text-muted-foreground"
                              />
                            )}
                            <span className="min-w-0 break-words">{task.title}</span>
                          </span>
                          <span className="block text-xs tabular-nums text-muted-foreground">
                            {taskTime(task, sharedLocale())}
                            {blocked && task.free > 0 && ` · ${t('overlap')}`}
                          </span>
                        </span>
                        <Badge variant={task.free > 0 ? 'info' : 'secondary'}>
                          {task.free > 0 ? t('free', { count: task.free }) : t('full')}
                        </Badge>
                      </label>
                      {on && variety !== undefined && (
                        <div className="px-4 pb-3 pl-12">
                          <NativeSelect
                            aria-label={t('varietyOf', { title: task.title })}
                            value={variety}
                            onChange={(e) => setChosen({ ...chosen, [task.id]: e.target.value })}
                          >
                            {Object.entries(task.variants)
                              .filter(([, left]) => left > 0)
                              .map(([variant, left]) => (
                                <option key={variant} value={variant}>
                                  {`${variant} (${t('free', { count: left })})`}
                                </option>
                              ))}
                          </NativeSelect>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </fieldset>

        <div className="space-y-4">
          <h2 className="font-sans text-base font-semibold">{t('you')}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={`${id}-name`}>{t('name')}</Label>
              <Input
                id={`${id}-name`}
                autoComplete="name"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-email`}>{t('email')}</Label>
              <Input
                id={`${id}-email`}
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            <Trans
              t={t}
              i18nKey="privacy"
              components={{
                privacy: (
                  <Link
                    to="/privacy"
                    target="_blank"
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  />
                ),
              }}
            />
          </p>
        </div>

        <div className="space-y-2">
          <div role="alert">
            <FieldError>{error}</FieldError>
          </div>
          <Button type="submit" size="lg" className="w-full" loading={sending} disabled={sending}>
            {picked.length ? t('submitCount', { count: picked.length }) : t('submit')}
          </Button>
        </div>
      </form>
    </GuestEventCard>
  );
}

/** After sending: the place is only theirs once they confirm the mail. */
function Sent({ email, onAgain }: { email: string; onAgain: () => void }) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteerLink' });
  const heading = useRef<HTMLHeadingElement>(null);
  // The form is gone: the keyboard and the screen reader go on here
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="space-y-4 text-center">
      <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary dark:bg-primary/25 dark:text-foreground">
        <MailCheck aria-hidden className="size-6" />
      </span>
      <div className="space-y-2">
        <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold outline-none">
          {t('sentTitle')}
        </h2>
        <p className="text-pretty text-sm">{t('sentText', { email })}</p>
        <p className="text-pretty text-sm text-muted-foreground">{t('sentHint')}</p>
      </div>
      <Button variant="outline" onClick={onAgain}>
        {t('sentAgain')}
      </Button>
    </div>
  );
}
