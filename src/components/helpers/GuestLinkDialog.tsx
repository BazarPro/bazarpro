import { Copy, Link2Off, QrCode, Share2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useNowPassing } from '../../hooks/useNowPassing';
import type { SaveVolunteerChange } from '../../hooks/useVolunteerChange';
import { sharedLocale } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useMutation, useQuery } from '../../lib/api/react';
import { downloadEventQr } from '../../lib/eventQrImage';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { getSiteUrl } from '../../lib/seo';
import {
  byDay,
  freePlaces,
  taskTime,
  type PlanningEvent,
  type VolunteerTask,
} from '../../shared/volunteers';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Notice } from '../ui/notice';
import { Skeleton } from '../ui/skeleton';
import { Switch } from '../ui/switch';

/**
 * The link for helpers without an account: open or closed, passing it on, and which tasks it
 * shows. Closing keeps who signed up.
 */
export function GuestLinkDialog({
  event,
  tasks,
  save,
  busy,
  onClose,
}: {
  event: PlanningEvent;
  tasks: VolunteerTask[];
  save: SaveVolunteerChange;
  busy: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation('organizer', { keyPrefix: 'volunteerPlan.link' });
  const id = useId();
  const link = useQuery(api.volunteerGuests.getLink, { eventId: event._id });
  const setLink = useMutation(api.volunteerGuests.setLink);
  const [switching, setSwitching] = useState(false);
  const now = useNowPassing(tasks.map((task) => task.starts));
  const upcoming = tasks.filter((task) => task.starts > now);
  const released = upcoming.filter((task) => task.external);
  const url = link ? `${getSiteUrl()}/volunteer/${link.token}` : '';

  const attempt = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (error) {
      // Closing the share sheet is no error
      if ((error as Error)?.name !== 'AbortError') toast.error(getUserFacingErrorMessage(error));
    }
  };
  const toggle = async (open: boolean) => {
    setSwitching(true);
    await attempt(() => setLink({ eventId: event._id, open }));
    setSwitching(false);
  };
  const release = (ids: string[], external: boolean) =>
    void save({ type: 'external', ids, external }, t(external ? 'released' : 'unreleased'));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('text')}</DialogDescription>
        </DialogHeader>
        {link === undefined ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <div className="space-y-5">
            <div className="flex items-center gap-3 rounded-lg border p-3">
              <div className="min-w-0 flex-1">
                <Label htmlFor={`${id}-open`} className="cursor-pointer">
                  {t('open')}
                </Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t(link?.open ? 'openHint' : 'closedHint')}
                </p>
              </div>
              <Switch
                id={`${id}-open`}
                checked={!!link?.open}
                disabled={switching}
                onCheckedChange={(on) => void toggle(!!on)}
              />
            </div>

            {link?.open && !link.live && <Notice>{t('notLive')}</Notice>}
            {link?.open && (
              <div className="space-y-2">
                <Label htmlFor={`${id}-url`}>{t('url')}</Label>
                <div className="flex gap-2">
                  <Input
                    id={`${id}-url`}
                    readOnly
                    value={url}
                    className="min-w-0 flex-1"
                    onFocus={(e) => e.target.select()}
                  />
                  <Button
                    type="button"
                    onClick={() =>
                      void attempt(async () => {
                        await navigator.clipboard.writeText(url);
                        toast.success(t('copied'));
                      })
                    }
                  >
                    <Copy /> {t('copy')}
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {typeof navigator.share === 'function' && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void attempt(() =>
                          navigator.share({ title: t('shareTitle', { event: event.title }), url })
                        )
                      }
                    >
                      <Share2 /> {t('share')}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void attempt(() =>
                        downloadEventQr(url, t('shareTitle', { event: event.title }))
                      )
                    }
                  >
                    <QrCode /> {t('qr')}
                  </Button>
                </div>
              </div>
            )}

            {upcoming.length > 0 && (
              <fieldset disabled={busy} className="min-w-0 space-y-2">
                <legend className="sr-only">{t('tasks')}</legend>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-medium" aria-live="polite">
                    {t('count', { count: released.length, total: upcoming.length })}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      const all = released.length < upcoming.length;
                      const changed = upcoming.filter((task) => task.external !== all);
                      release(
                        changed.map((task) => task.id),
                        all
                      );
                    }}
                  >
                    {t(released.length < upcoming.length ? 'all' : 'none')}
                  </Button>
                </div>
                <div className="max-h-72 overflow-y-auto rounded-lg border">
                  {byDay(upcoming, sharedLocale()).map(({ day, tasks }) => (
                    <div key={day}>
                      <p className="border-b bg-muted px-3 py-1.5 text-xs font-semibold">{day}</p>
                      <ul className="divide-y border-b last:border-b-0">
                        {tasks.map((task) => (
                          <li key={task.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                            <Label
                              htmlFor={`${id}-${task.id}`}
                              className="block min-w-0 flex-1 cursor-pointer leading-snug"
                            >
                              <span className="block break-words">{task.title}</span>
                              <span className="block text-xs font-normal tabular-nums text-muted-foreground">
                                {taskTime(task, sharedLocale())} ·{' '}
                                {freePlaces(task) > 0
                                  ? t('free', { count: freePlaces(task) })
                                  : t('full')}
                              </span>
                            </Label>
                            <Switch
                              id={`${id}-${task.id}`}
                              checked={task.external}
                              onCheckedChange={(on) => release([task.id], !!on)}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
                {link?.open && released.length === 0 && (
                  <p className="flex items-start gap-2 text-xs text-muted-foreground">
                    <Link2Off aria-hidden className="mt-px size-3.5 shrink-0" /> {t('noneReleased')}
                  </p>
                )}
              </fieldset>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
