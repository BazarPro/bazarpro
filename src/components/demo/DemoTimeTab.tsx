import { ChevronsLeft, ChevronsRight, Mail } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import { localTime, toLocalValue } from '../../lib/eventDates';
import { cn, formatDateRangeDE } from '../../lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import type { RunDemoAction } from './DemoToolsPanel';
import { currentPhase, demoPhases, minutesUntilNow, type DemoEvent } from './demoPhases';

const STEPS = [
  ['hour', 60],
  ['day', 24 * 60],
  ['week', 7 * 24 * 60],
] as const;

export function DemoTimeTab({
  event,
  busy,
  run,
}: {
  event: DemoEvent;
  busy: boolean;
  run: RunDemoAction;
}) {
  const { t } = useTranslation('admin');
  const shiftEvent = useMutation(api.demoTools.shiftEvent);
  const runDueJobs = useMutation(api.demoTools.runDueJobs);
  // Typed but not applied yet; a move elsewhere shows its new start
  const [typed, setTyped] = useState<{ for: number; value: string } | null>(null);
  const start = typed?.for === event.startDate ? typed.value : toLocalValue(event.startDate);

  const move = (minutes: number) => run(() => shiftEvent({ eventId: event._id, minutes }));
  const wanted = Math.round((localTime(start) - event.startDate) / 60_000);
  const phase = currentPhase(event, Date.now());

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-medium" data-testid="demo-tools-dates">
          {formatDateRangeDE(event.startDate, event.endDate)}
        </p>
        <p className="text-xs text-muted-foreground">{t('demoTools.time.hint')}</p>
      </div>
      <div className="space-y-1.5">
        {(['back', 'forward'] as const).map((direction) => {
          const Icon = direction === 'back' ? ChevronsLeft : ChevronsRight;
          return (
            <div
              key={direction}
              role="group"
              aria-label={t(`demoTools.time.${direction}`)}
              className="flex items-center justify-between gap-2"
            >
              <p className="flex items-center gap-1 text-sm">
                <Icon className="size-3.5" />
                {t(`demoTools.time.${direction}`)}
              </p>
              <div className="flex gap-1">
                {STEPS.map(([step, minutes]) => (
                  <Button
                    key={step}
                    variant="outline"
                    size="sm"
                    className="px-2.5"
                    disabled={busy}
                    // Time goes on when the bazaar comes closer
                    onClick={() => void move(direction === 'back' ? minutes : -minutes)}
                  >
                    {t(`demoTools.time.${step}`)}
                  </Button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div>
        <p className="mb-1 text-xs font-medium text-muted-foreground">{t('demoTools.time.jump')}</p>
        <ol className="overflow-hidden rounded-lg border">
          {demoPhases(event).map(({ phase: key, at }) => (
            <li key={key} className="border-b last:border-b-0">
              <button
                type="button"
                disabled={busy}
                aria-current={key === phase ? 'step' : undefined}
                onClick={() => void move(minutesUntilNow(at, Date.now()))}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent disabled:opacity-50',
                  key === phase && 'bg-primary/10 font-medium'
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'size-2 shrink-0 rounded-full',
                    key === phase ? 'bg-primary' : 'bg-input'
                  )}
                />
                {t(`demoTools.phases.${key}`)}
              </button>
            </li>
          ))}
        </ol>
      </div>
      <form
        onSubmit={(submit) => {
          submit.preventDefault();
          if (wanted) void move(wanted);
        }}
      >
        <Label htmlFor="demo-tools-start" className="mb-1 text-xs text-muted-foreground">
          {t('demoTools.time.start')}
        </Label>
        <div className="flex gap-2">
          <Input
            id="demo-tools-start"
            type="datetime-local"
            value={start}
            onChange={(change) => setTyped({ for: event.startDate, value: change.target.value })}
            className="min-w-0 flex-1 dark:[color-scheme:dark]"
          />
          <Button type="submit" variant="outline" disabled={busy || !wanted}>
            {t('demoTools.time.move')}
          </Button>
        </div>
      </form>
      <Button
        variant="outline"
        className="w-full"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            await runDueJobs({});
            toast.success(t('demoTools.time.jobsDone'));
          })
        }
      >
        <Mail />
        {t('demoTools.time.jobs')}
      </Button>
    </div>
  );
}
