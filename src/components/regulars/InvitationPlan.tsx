import { useState, type ReactNode } from 'react';
import { CalendarClock, Check, CircleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useNowPassing } from '../../hooks/useNowPassing';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { Doc, InvitationList } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { eventApproval } from '../../lib/eventApproval';
import { publication } from '../../lib/publication';
import { cn, formatDateTimeDE } from '../../lib/utils';
import {
  getRegistrationState,
  itemRegistrationClosesAt,
  registrationTimes,
  resolveEventFeatures,
} from '../../shared/eventFeatures';
import { spotsLeft } from '../participation/registrationText';
import { Button } from '../ui/button';
import { ScheduleDialog } from './ScheduleDialog';

const DAY = 24 * 3600 * 1000;

/** A date at 10 o'clock: a usual time for a mail */
function morning(time: number): number {
  return new Date(time).setHours(10, 0, 0, 0);
}

/**
 * Who may register when, as two steps: the regulars by invitation, then everyone. Both have
 * one time each; the order is up to the organizer.
 */
export function InvitationPlan({ event, list }: { event: Doc<'events'>; list: InvitationList }) {
  const { t } = useTranslation('organizer');
  const plan = useMutation(api.invitationLists.plan);
  const setStart = useMutation(api.events.setRegistrationStart);
  const reserve = useMutation(api.invitationLists.reserveNumbers);
  const [open, setOpen] = useState<'regulars' | 'everyone' | 'numbers' | null>(null);
  const waiting = list.entries.filter((entry) => entry.status === 'waiting');
  const sendAt = waiting.find((entry) => entry.sendAt !== undefined)?.sendAt;
  const { labelMark, sellerNumbersUntil: numbersUntil } = resolveEventFeatures(event);
  const now = useNowPassing([...registrationTimes(event), sendAt, event.publishAt, numbersUntil]);
  const state = getRegistrationState(event, now);
  const pending = list.entries.filter(
    (entry) => entry.status === 'waiting' || entry.status === 'invited'
  ).length;
  const places = spotsLeft(event);
  // Numbers are only promised where the labels show them (#418)
  const numbers =
    labelMark === 'sellerNumber' &&
    list.entries.some(
      (entry) => entry.status !== 'joined' && entry.status !== 'left' && entry.sellerNumber
    );
  const numbersPassed = numbersUntil !== undefined && numbersUntil <= now;
  const deadline = Math.min(itemRegistrationClosesAt(event), event.endDate);

  const attempt = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action();
      toast.success(done);
      return true;
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
      return false;
    }
  };

  const due = sendAt !== undefined && sendAt <= now;
  const published = publication(event, now) === 'published';
  // Planned and approved already: the mails have a time, the later one of the two
  const opens =
    event.publishAt !== undefined && [null, 'approved'].includes(eventApproval(event))
      ? event.publishAt
      : undefined;
  const regularsText =
    waiting.length === 0
      ? t('regulars.plan.allSent')
      : sendAt === undefined
        ? t('regulars.plan.notPlanned', { count: waiting.length })
        : !published && opens !== undefined
          ? t('regulars.plan.sendsAt', {
              count: waiting.length,
              time: formatDateTimeDE(Math.max(sendAt, opens)),
            })
          : !list.canSend
            ? t(`regulars.plan.${published ? 'afterApproval' : 'afterPublication'}`, {
                count: waiting.length,
              })
            : due
              ? t('regulars.plan.sending', { count: waiting.length })
              : t('regulars.plan.sendsAt', {
                  count: waiting.length,
                  time: formatDateTimeDE(sendAt),
                });
  const opensAt = !state.open && state.reason === 'notYet' ? state.opensAt : undefined;
  const everyoneText =
    !published && (state.open || opensAt !== undefined)
      ? opensAt !== undefined && opensAt > (event.publishAt ?? Infinity)
        ? t('regulars.plan.opensAt', { time: formatDateTimeDE(opensAt) })
        : t('regulars.plan.withPublication')
      : state.open
        ? t('regulars.plan.openNow', { time: formatDateTimeDE(state.closesAt) })
        : opensAt !== undefined
          ? t('regulars.plan.opensAt', { time: formatDateTimeDE(opensAt) })
          : state.reason === 'items'
            ? t('registrationPanel.itemsClosed')
            : t('regulars.plan.invitationOnly');

  return (
    <section
      aria-label={t('regulars.plan.title')}
      className="rounded-xl border bg-card shadow-xs"
      data-testid="invitation-plan"
    >
      <ol className="divide-y">
        <Step
          number={1}
          done={waiting.length === 0}
          title={t('regulars.plan.regulars')}
          text={regularsText}
          action={
            waiting.length > 0 && (
              <>
                {sendAt !== undefined && !due && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      void attempt(
                        () => plan({ eventId: event._id, sendAt: null }),
                        t('regulars.plan.cancelled')
                      )
                    }
                  >
                    {t('regulars.plan.cancel')}
                  </Button>
                )}
                {!(due && list.canSend) && (
                  <Button
                    size="sm"
                    variant={sendAt === undefined ? 'default' : 'outline'}
                    onClick={() => setOpen('regulars')}
                  >
                    <CalendarClock className="size-4" />
                    {t(sendAt === undefined ? 'regulars.plan.invite' : 'regulars.plan.change')}
                  </Button>
                )}
              </>
            )
          }
        />
        <Step
          number={2}
          done={state.open && published}
          title={t('regulars.plan.everyone')}
          text={everyoneText}
          action={
            // Closed items are opened on their own page: opening here would change nothing
            (state.open || state.reason !== 'items') && (
              <Button size="sm" variant="outline" onClick={() => setOpen('everyone')}>
                <CalendarClock className="size-4" />
                {t('regulars.plan.change')}
              </Button>
            )
          }
        />
        {numbers && (
          <Step
            number={3}
            done={numbersPassed}
            title={t('regulars.numbers.title')}
            text={
              numbersUntil === undefined
                ? t('regulars.numbers.always')
                : t(numbersPassed ? 'regulars.numbers.passed' : 'regulars.numbers.until', {
                    time: formatDateTimeDE(numbersUntil),
                  })
            }
            action={
              <Button size="sm" variant="outline" onClick={() => setOpen('numbers')}>
                <CalendarClock className="size-4" />
                {t(numbersUntil === undefined ? 'regulars.numbers.set' : 'regulars.plan.change')}
              </Button>
            }
          />
        )}
      </ol>
      {places !== undefined && places < pending && (
        <p className="flex items-start gap-2 border-t px-4 py-3 text-sm sm:px-5">
          <CircleAlert
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-warning-soft-foreground"
          />
          <span>
            {t('regulars.plan.places', { count: places, people: pending })}{' '}
            <Link
              to={`/events/view/${event._id}/settings?tab=registration`}
              className="font-medium text-primary hover:underline"
            >
              {t('regulars.plan.placesAction')}
            </Link>
          </span>
        </p>
      )}
      <ScheduleDialog
        open={open === 'regulars'}
        onOpenChange={(next) => setOpen(next ? 'regulars' : null)}
        title={t('regulars.send.title', { count: waiting.length })}
        text={t('regulars.send.text')}
        now={{
          title: t('regulars.send.now'),
          hint: t(
            list.canSend
              ? 'regulars.send.nowHint'
              : published
                ? 'regulars.send.approvalHint'
                : 'regulars.send.publicationHint'
          ),
          submit: t('regulars.send.nowSubmit'),
        }}
        later={{
          title: t('regulars.send.later'),
          hint: t('regulars.send.laterHint'),
          submit: t('regulars.send.laterSubmit'),
        }}
        value={due ? undefined : sendAt}
        suggestion={morning(now + DAY)}
        max={event.endDate}
        onSave={(time) =>
          attempt(
            () => plan({ eventId: event._id, sendAt: time ?? Date.now() }),
            time === null || !list.canSend
              ? t(
                  list.canSend
                    ? 'regulars.send.sentNow'
                    : published
                      ? 'regulars.send.sentAfterApproval'
                      : 'regulars.send.sentAfterPublication'
                )
              : t('regulars.send.planned', { time: formatDateTimeDE(time) })
          )
        }
      />
      <ScheduleDialog
        open={open === 'everyone'}
        onOpenChange={(next) => setOpen(next ? 'everyone' : null)}
        title={t('regulars.open.title')}
        text={t('regulars.open.text')}
        now={{
          title: t('regulars.open.now'),
          hint: t('regulars.open.nowHint'),
          submit: t('regulars.open.nowSubmit'),
        }}
        later={{
          title: t('regulars.open.later'),
          hint: t('regulars.open.laterHint'),
          submit: t('regulars.open.laterSubmit'),
        }}
        value={opensAt}
        // A week for the regulars alone, if the bazaar is far enough away
        suggestion={Math.min(
          morning(Math.max(sendAt ?? 0, now) + 7 * DAY),
          Math.max(deadline - DAY, now + 3600_000)
        )}
        max={deadline}
        onSave={(time) =>
          attempt(
            () => setStart({ eventId: event._id, startsAt: time }),
            time === null
              ? t('regulars.open.openedNow')
              : t('regulars.open.planned', { time: formatDateTimeDE(time) })
          )
        }
      />
      <ScheduleDialog
        open={open === 'numbers'}
        onOpenChange={(next) => setOpen(next ? 'numbers' : null)}
        title={t('regulars.numbers.dialogTitle')}
        text={t('regulars.numbers.dialogText')}
        now={{
          title: t('regulars.numbers.alwaysOption'),
          hint: t('regulars.numbers.alwaysHint'),
          submit: t('regulars.numbers.submit'),
        }}
        later={{
          title: t('regulars.numbers.untilOption'),
          hint: t('regulars.numbers.untilHint'),
          submit: t('regulars.numbers.submit'),
        }}
        value={numbersPassed ? undefined : numbersUntil}
        // Two weeks to answer, if the bazaar is far enough away
        suggestion={Math.min(
          morning(Math.max(sendAt ?? 0, now) + 14 * DAY),
          Math.max(event.startDate - DAY, now + 3600_000)
        )}
        max={event.endDate}
        onSave={(time) =>
          attempt(
            () => reserve({ eventId: event._id, until: time }),
            time === null
              ? t('regulars.numbers.savedAlways')
              : t('regulars.numbers.saved', { time: formatDateTimeDE(time) })
          )
        }
      />
    </section>
  );
}

function Step({
  number,
  done,
  title,
  text,
  action,
}: {
  number: number;
  done: boolean;
  title: string;
  text: string;
  action: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:px-5">
      <span
        aria-hidden
        className={cn(
          'flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
          done ? 'bg-success-soft text-success-soft-foreground' : 'bg-muted text-foreground'
        )}
      >
        {done ? <Check className="size-4" /> : number}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        <span className="block text-sm text-muted-foreground">{text}</span>
      </span>
      {action && <span className="flex gap-1 max-sm:w-full max-sm:pl-11">{action}</span>}
    </li>
  );
}
