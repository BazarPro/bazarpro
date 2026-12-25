import { CalendarClock, Database, FlaskConical, ToggleRight, Users, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useOptionalQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { isFullscreenDesk } from '../../lib/fullscreenDesk';
import { currentEvent } from '../../lib/selectedEvent';
import { cn, formatDateDEShort } from '../../lib/utils';
import { Button } from '../ui/button';
import { NativeSelect } from '../ui/native-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { DemoAccountTab } from './DemoAccountTab';
import { DemoDataTab } from './DemoDataTab';
import { DemoSwitchesTab } from './DemoSwitchesTab';
import { DemoTimeTab } from './DemoTimeTab';
import { setDemoToolsOpen } from './demoToolsState';

const EVENT_KEY = 'bazarpro.demoTools.event';

function rememberedEvent(): string | null {
  try {
    return sessionStorage.getItem(EVENT_KEY);
  } catch {
    return null;
  }
}

const EVENT_PAGE = /\/(?:events\/view|public-events)\/([^/]+)/;

/** One action at a time, its error as a message. */
export type RunDemoAction = (action: () => Promise<unknown>) => Promise<void>;

/**
 * Stays open beside the page, so what changes there is visible at once: at the bottom right,
 * on phones above the tab bar.
 */
export function DemoToolsPanel() {
  const { t } = useTranslation('admin');
  const { pathname } = useLocation();
  const [chosen, setChosen] = useState(rememberedEvent);
  const [busy, setBusy] = useState(false);

  // The bazaar on the page comes first, else the one chosen here
  const pageEvent = pathname.match(EVENT_PAGE)?.[1] as Id<'events'> | undefined;
  const list = useOptionalQuery(api.demoTools.get, {});
  const known = (id?: string | null) => list?.events.find((event) => event._id === id)?._id;
  const eventId =
    known(pageEvent) ?? known(chosen) ?? currentEvent(list?.events ?? [])?._id ?? undefined;
  // Still the same bazaar on a page without one, e.g. as administrator, and after a reload
  useEffect(() => {
    if (!eventId) return;
    setChosen(eventId);
    try {
      sessionStorage.setItem(EVENT_KEY, eventId);
    } catch {
      // Private mode: chosen until the page is left
    }
  }, [eventId]);
  const chosenOverview = useOptionalQuery(api.demoTools.get, eventId ? { eventId } : 'skip');
  const tools = chosenOverview ?? list;
  if (!tools) return null;

  const run: RunDemoAction = async (action) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error, { fallback: t('demoTools.failed') }));
    } finally {
      setBusy(false);
    }
  };

  const event = tools.event;
  const noEvent = (
    <p className="py-6 text-center text-sm text-muted-foreground">{t('demoTools.chooseEvent')}</p>
  );

  return (
    <aside
      aria-label={t('demoTools.title')}
      aria-busy={busy}
      data-testid="demo-tools"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setDemoToolsOpen(false);
      }}
      className={cn(
        'fixed inset-x-2 z-40 flex max-h-[60dvh] flex-col rounded-2xl border bg-card text-card-foreground shadow-xl sm:left-auto sm:right-4 sm:w-[26rem] lg:bottom-4 lg:max-h-[80dvh]',
        isFullscreenDesk(pathname) ? 'bottom-2' : 'bottom-[calc(5rem+env(safe-area-inset-bottom))]'
      )}
    >
      <div className="flex items-center gap-2 border-b py-2 pl-4 pr-2">
        <FlaskConical className="size-4 shrink-0 text-primary" />
        <h2 className="flex-1 text-sm font-semibold">{t('demoTools.title')}</h2>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setDemoToolsOpen(false)}
          aria-label={t('demoTools.close')}
        >
          <X />
        </Button>
      </div>
      <Tabs defaultValue="account" className="min-h-0 flex-1 gap-3 p-3">
        <NativeSelect
          aria-label={t('demoTools.event')}
          value={eventId ?? ''}
          // On a bazaar's page the tools work on that one
          disabled={!!known(pageEvent)}
          onChange={(change) => setChosen(change.target.value)}
        >
          {!eventId && <option value="">{t('demoTools.noEvent')}</option>}
          {tools.events.map((option) => (
            <option key={option._id} value={option._id}>
              {`${option.title} · ${formatDateDEShort(option.startDate)}`}
            </option>
          ))}
        </NativeSelect>
        {tools.control && (
          <TabsList className="w-full shrink-0">
            <Tab value="account" icon={<Users />} label={t('demoTools.tabs.account')} />
            <Tab value="time" icon={<CalendarClock />} label={t('demoTools.tabs.time')} />
            <Tab value="data" icon={<Database />} label={t('demoTools.tabs.data')} />
            <Tab value="switches" icon={<ToggleRight />} label={t('demoTools.tabs.switches')} />
          </TabsList>
        )}
        <div className="-m-1 min-h-0 overflow-y-auto p-1">
          <TabsContent value="account">
            <DemoAccountTab tools={tools} eventId={eventId} busy={busy} run={run} />
          </TabsContent>
          {tools.control && (
            <>
              <TabsContent value="time">
                {event ? <DemoTimeTab event={event} busy={busy} run={run} /> : noEvent}
              </TabsContent>
              <TabsContent value="data">
                {event ? <DemoDataTab event={event} busy={busy} run={run} /> : noEvent}
              </TabsContent>
              <TabsContent value="switches">
                <DemoSwitchesTab tools={tools} busy={busy} run={run} />
              </TabsContent>
            </>
          )}
        </div>
      </Tabs>
    </aside>
  );
}

function Tab({ value, icon, label }: { value: string; icon: ReactNode; label: string }) {
  return (
    <TabsTrigger value={value}>
      <span className="hidden sm:contents">{icon}</span>
      {label}
    </TabsTrigger>
  );
}
