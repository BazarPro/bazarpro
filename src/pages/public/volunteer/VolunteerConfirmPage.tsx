import { CalendarPlus, Check, HeartHandshake, LinkIcon, ShoppingBasket } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { ConfirmDialog } from '../../../components/ui/confirm-dialog';
import { ErrorState } from '../../../components/ui/error-state';
import { PageSkeleton } from '../../../components/ui/loading';
import { Notice } from '../../../components/ui/notice';
import { useNowPassing } from '../../../hooks/useNowPassing';
import { usePublicQuery } from '../../../hooks/usePublicQuery';
import { sharedLocale } from '../../../i18n/format';
import { api } from '../../../lib/api/functions';
import { useMutation } from '../../../lib/api/react';
import { downloadIcsEvent } from '../../../lib/calendar';
import { getUserFacingErrorMessage } from '../../../lib/errors';
import { formatBerlinRange } from '../../../shared/berlinTime';
import type { GuestEntry } from '../../../shared/volunteers';
import { GuestEventCard } from './GuestEventCard';

/**
 * Behind the link in the mail to a helper without an account: confirming the sign-up, and
 * later seeing or withdrawing it. Confirming takes a click, as mail programs open links.
 */
export function VolunteerConfirmPage() {
  const { t } = useTranslation('events', { keyPrefix: 'volunteerLink' });
  const { token = '' } = useParams<{ token: string }>();
  const mine = usePublicQuery(api.volunteerGuests.getMine, { token });
  const confirm = useMutation(api.volunteerGuests.confirm);
  const withdraw = useMutation(api.volunteerGuests.withdraw);
  const now = useNowPassing(mine?.entries.map((entry) => entry.starts) ?? []);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ joined: number; missed: string[] }>();
  const [leaving, setLeaving] = useState<GuestEntry>();

  if (mine === undefined) return <PageSkeleton />;
  if (!mine) {
    return <ErrorState icon={LinkIcon} title={t('goneTitle')} description={t('goneText')} />;
  }
  const { event, wishes, entries, link, contact } = mine;
  const possible = wishes.some((wish) => wish.possible);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <GuestEventCard event={event} eyebrow={t('eyebrow')}>
      <div role="status" className="space-y-3 empty:hidden">
        {result && result.joined > 0 && (
          <Notice variant="success" title={t('confirmedTitle')}>
            {t('confirmedText')}
          </Notice>
        )}
        {result && result.missed.length > 0 && (
          <Notice variant="warning" title={t('missedTitle')}>
            {t('missedText', { titles: result.missed.join(', ') })}
          </Notice>
        )}
      </div>

      {wishes.length > 0 && !result && (
        <section className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">{t('confirmTitle', { name: mine.name })}</h2>
            <p className="text-sm text-muted-foreground">{t('confirmText')}</p>
          </div>
          <ul className="divide-y rounded-lg border">
            {wishes.map((wish) => (
              <TaskRow key={wish.id} task={wish}>
                {!wish.possible && <Badge variant="warning">{t('notPossible')}</Badge>}
              </TaskRow>
            ))}
          </ul>
          {possible ? (
            <Button
              size="lg"
              className="w-full"
              loading={busy}
              disabled={busy}
              onClick={() => void run(async () => setResult(await confirm({ token })))}
            >
              <HeartHandshake /> {t('confirm')}
            </Button>
          ) : (
            <Notice variant="warning">{t('allTaken')}</Notice>
          )}
        </section>
      )}

      {entries.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">{t('mine')}</h2>
          <ul className="divide-y rounded-lg border">
            {entries.map((entry) => (
              <TaskRow key={entry.id} task={entry} note={entry.instructions}>
                <Badge variant="success">
                  <Check /> {t(entry.confirmed ? 'done' : 'signed')}
                </Badge>
                {entry.starts > now && (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8"
                    aria-label={t('calendarFor', { title: entry.title })}
                    title={t('calendar')}
                    onClick={() =>
                      downloadIcsEvent({
                        title: `${entry.title} · ${event.title}`,
                        description: entry.instructions,
                        location: event.place,
                        startDate: entry.starts,
                        endDate: entry.ends,
                      })
                    }
                  >
                    <CalendarPlus />
                  </Button>
                )}
                {!entry.confirmed && entry.starts > now && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    aria-label={t('leaveFor', { title: entry.title })}
                    onClick={() => setLeaving(entry)}
                  >
                    {t('leave')}
                  </Button>
                )}
              </TaskRow>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">{t('mineHint')}</p>
        </section>
      )}

      {!entries.length && (result || !wishes.length) && !result?.missed.length && (
        <Notice title={t('nothingTitle')}>{t('nothingText')}</Notice>
      )}
      {(link || contact) && (
        <div className="space-y-3 border-t pt-4 text-sm">
          {contact && (
            <p className="whitespace-pre-line break-words text-muted-foreground">
              {t('contact', { contact })}
            </p>
          )}
          {link && (
            <Button asChild variant="outline" size="sm">
              <Link to={`/volunteer/${encodeURIComponent(link)}`}>{t('more')}</Link>
            </Button>
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!leaving}
        onOpenChange={(open) => !open && setLeaving(undefined)}
        title={t('leaveTitle', { title: leaving?.title })}
        description={t('leaveText')}
        confirmLabel={t('leave')}
        destructive
        onConfirm={() => {
          if (!leaving) return;
          void run(async () => {
            await withdraw({ token, entryId: leaving.id });
            setResult(undefined);
            toast.success(t('left'));
          });
        }}
      />
    </GuestEventCard>
  );
}

function TaskRow({
  task,
  note,
  children,
}: {
  task: {
    title: string;
    starts: number;
    ends: number;
    supplies: boolean;
    variant: string | null;
  };
  note?: string;
  children?: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex items-center gap-1.5 font-medium">
          {task.supplies && (
            <ShoppingBasket aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          )}
          <span className="min-w-0 break-words">
            {[task.title, task.variant].filter(Boolean).join(' · ')}
          </span>
        </div>
        <div className="text-xs tabular-nums text-muted-foreground">
          {formatBerlinRange(task.starts, task.ends, sharedLocale())}
        </div>
        {note && <div className="mt-0.5 break-words text-xs">{note}</div>}
      </div>
      {children}
    </li>
  );
}
