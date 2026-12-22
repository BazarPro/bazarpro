import { useEffect, useRef, useState } from 'react';
import { CalendarPlus, Check, Gift, HandHeart, ShoppingBasket } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useNowPassing } from '../../hooks/useNowPassing';
import { useVolunteerChange } from '../../hooks/useVolunteerChange';
import { sharedLocale } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import { downloadIcsEvent } from '../../lib/calendar';
import type { Id } from '../../lib/api/types';
import { formatBerlinRange } from '../../shared/berlinTime';
import {
  byDay,
  freePlaces,
  takenOf,
  taskTime,
  type PlanningEvent,
  type VolunteerEntry,
  type VolunteerTask,
} from '../../shared/volunteers';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { NativeSelect } from '../ui/native-select';

const HASH = '#mithelfen';
/** So many open tasks are shown at once; the rest behind a button */
const SHOWN = 6;

/** What the seller signed up for, and what is still open to them */
function useMyVolunteering(eventId: Id<'events'>) {
  const plan = useQuery(api.volunteers.plan, { eventId, roster: false });
  const now = useNowPassing(plan?.tasks.map((task) => task.starts) ?? []);
  const mine = (plan?.entries ?? []).flatMap((entry) => {
    const task = plan?.tasks.find((candidate) => candidate.id === entry.taskId);
    return task ? [{ entry, task }] : [];
  });
  mine.sort((a, b) => a.task.starts - b.task.starts);
  const open = (plan?.tasks ?? []).filter(
    (task) =>
      task.starts > now && freePlaces(task) > 0 && !mine.some((own) => own.task.id === task.id)
  );
  return { plan, now, mine, open };
}

/** Sellers sign up to help on the page of the bazaar: one tap per shift. */
export function VolunteerSignup({ event }: { event: PlanningEvent }) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteers' });
  const locale = sharedLocale();
  const { plan, now, mine, open } = useMyVolunteering(event._id);
  const { save, busy } = useVolunteerChange(event._id);
  const [showAll, setShowAll] = useState(false);
  const section = useRef<HTMLElement>(null);
  const { hash } = useLocation();
  const shown = !!plan && plan.tasks.length > 0 && (mine.length > 0 || event.endDate > now);

  // The bazaar card links here; the section is there only once the plan has loaded
  useEffect(() => {
    if (shown && hash === HASH) section.current?.scrollIntoView?.({ block: 'start' });
  }, [shown, hash]);
  if (!shown) return null;

  const visible = showAll ? open : open.slice(0, SHOWN);
  const days = byDay(visible, locale);
  const overlaps = (task: VolunteerTask) =>
    !task.supplies &&
    mine.some(({ task: own }) => !own.supplies && own.starts < task.ends && task.starts < own.ends);

  return (
    <section
      ref={section}
      aria-labelledby="volunteer-signup"
      className="scroll-mt-24 overflow-hidden rounded-xl border bg-card text-sm shadow-xs"
    >
      <div className="space-y-1 p-4 sm:p-5">
        <h2 id="volunteer-signup" className="flex items-center gap-2 text-lg font-semibold">
          <HandHeart className="size-5 text-primary" /> {t('signupTitle')}
        </h2>
        <p className="text-muted-foreground">{t(open.length ? 'signupText' : 'allStaffed')}</p>
        {plan.rewards.map((reward) => {
          const group = event.features?.feeGroups?.find((g) => g.id === reward.groupId);
          return (
            group && (
              <p key={`${reward.supplies}${reward.minimum}`} className="flex items-start gap-2">
                <Gift className="mt-0.5 size-4 shrink-0 text-primary" />
                {t('signupBonus', {
                  count: reward.minimum,
                  kind: t(reward.supplies ? 'lists' : 'shifts'),
                  group: group.label,
                  commission: group.commission,
                })}
              </p>
            )
          );
        })}
      </div>

      {mine.length > 0 && (
        <>
          <h3 className="border-y bg-muted/50 px-4 py-2 font-sans text-sm font-semibold sm:px-5">
            {t('mineTitle')}
          </h3>
          <ul className="divide-y">
            {mine.map(({ entry, task }) => (
              <li key={entry.id} className="flex flex-wrap items-center gap-2 px-4 py-3 sm:px-5">
                <TaskText
                  task={task}
                  time={formatBerlinRange(task.starts, task.ends, locale)}
                  entry={entry}
                />
                <Badge variant="success">
                  <Check /> {t(entry.confirmed ? 'done' : 'signed')}
                </Badge>
                {task.starts > now && (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8"
                    aria-label={t('calendar')}
                    title={t('calendar')}
                    onClick={() =>
                      downloadIcsEvent({
                        title: t('calendarTitle', { task: task.title, event: event.title }),
                        description: task.instructions,
                        location: event.location,
                        startDate: task.starts,
                        endDate: task.ends,
                      })
                    }
                  >
                    <CalendarPlus />
                  </Button>
                )}
                {!entry.confirmed && task.starts > now && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-label={t('leaveFor', { title: task.title })}
                    onClick={() => void save({ type: 'leave', id: entry.id }, t('left'))}
                  >
                    {t('leave')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {days.map(({ day, tasks }) => (
        <div key={day}>
          <h3 className="border-y bg-muted/50 px-4 py-2 font-sans text-sm font-semibold sm:px-5">
            {day}
          </h3>
          <ul className="divide-y">
            {tasks.map((task) => (
              <OpenTask
                key={task.id}
                task={task}
                overlap={overlaps(task)}
                busy={busy}
                onJoin={(variant) => void save({ type: 'join', id: task.id, variant }, t('joined'))}
              />
            ))}
          </ul>
        </div>
      ))}
      {open.length > visible.length && (
        <div className="border-t p-2 text-center">
          <Button variant="ghost" size="sm" onClick={() => setShowAll(true)}>
            {t('showAll', { count: open.length - visible.length })}
          </Button>
        </div>
      )}
    </section>
  );
}

function OpenTask({
  task,
  overlap,
  busy,
  onJoin,
}: {
  task: VolunteerTask;
  overlap: boolean;
  busy: boolean;
  onJoin: (variant?: string) => void;
}) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteers' });
  const [chosen, setChosen] = useState('');
  const varieties = Object.keys(task.variants).filter((v) => takenOf(task, v) < task.variants[v]);
  const variant = varieties.includes(chosen) ? chosen : varieties[0];
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
      <TaskText task={task} time={taskTime(task, sharedLocale())} free={freePlaces(task)} />
      {overlap ? (
        <span className="text-xs text-muted-foreground">{t('overlap')}</span>
      ) : (
        <>
          {variant && (
            <NativeSelect
              className="w-36 max-sm:order-1 max-sm:w-full"
              aria-label={t('variety')}
              value={variant}
              onChange={(e) => setChosen(e.target.value)}
            >
              {varieties.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          )}
          <Button
            size="sm"
            variant="soft"
            disabled={busy}
            aria-label={t('joinFor', { title: task.title })}
            onClick={() => onJoin(variant)}
          >
            {t('join')}
          </Button>
        </>
      )}
    </li>
  );
}

function TaskText({
  task,
  time,
  free,
  entry,
}: {
  task: VolunteerTask;
  time: string;
  free?: number;
  entry?: VolunteerEntry;
}) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteers' });
  return (
    <div className="min-w-0 flex-1 basis-40">
      <div className="flex items-center gap-1.5 break-words font-medium">
        {task.supplies && <ShoppingBasket className="size-4 shrink-0 text-muted-foreground" />}
        {[task.title, entry?.variant].filter(Boolean).join(' · ')}
      </div>
      <div className="text-xs tabular-nums text-muted-foreground">
        {time}
        {free !== undefined && ` · ${t('free', { count: free })}`}
      </div>
      {task.instructions && <div className="mt-0.5 break-words text-xs">{task.instructions}</div>}
    </div>
  );
}

/** Lines on the card of the bazaar: the own shifts, else that help is still wanted. */
export function VolunteerCardLines({
  event,
  page,
  from,
}: {
  event: PlanningEvent;
  page: string;
  from: string;
}) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteers' });
  const { now, mine, open } = useMyVolunteering(event._id);
  const upcoming = mine.filter(({ task }) => task.ends > now);
  const free = open.reduce((sum, task) => sum + freePlaces(task), 0);
  if (!upcoming.length && !free) return null;
  return (
    <>
      {upcoming.map(({ entry, task }) => (
        <li key={entry.id} className="flex items-start gap-2 text-muted-foreground">
          <HandHeart className="mt-0.5 size-4 shrink-0" />
          <span>
            <span className="font-medium text-foreground">
              {t(task.supplies ? 'cardMineList' : 'cardMine')}:
            </span>{' '}
            {[task.title, entry.variant].filter(Boolean).join(' · ')},{' '}
            {formatBerlinRange(task.starts, task.ends, sharedLocale())}
          </span>
        </li>
      ))}
      {!upcoming.length && (
        <li className="flex items-start gap-2">
          <HandHeart className="mt-0.5 size-4 shrink-0 text-primary" />
          <Link
            to={page + HASH}
            state={{ from }}
            className="relative z-10 font-medium text-primary hover:underline"
          >
            {t('cardOpen', { count: free })}
          </Link>
        </li>
      )}
    </>
  );
}
