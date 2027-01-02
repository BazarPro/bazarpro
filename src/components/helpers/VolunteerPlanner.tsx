import { useState } from 'react';
import {
  ChevronRight,
  Clock,
  EyeOff,
  Gift,
  Link2,
  Mail,
  Megaphone,
  Plus,
  Printer,
  ShieldCheck,
  ShoppingBasket,
  Users,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { useNowPassing } from '../../hooks/useNowPassing';
import { useVolunteerChange } from '../../hooks/useVolunteerChange';
import { sharedLocale } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import type { VendorWithCalculations } from '../../lib/api/types';
import { HELPER_PERMISSIONS } from '../../shared/constants';
import {
  byDay,
  entryState,
  freePlaces,
  staffing,
  taskTime,
  type EntryState,
  type PlanningEvent,
  type VolunteerEntry,
  type VolunteerTask,
} from '../../shared/volunteers';
import { BroadcastDialog } from '../broadcasts/BroadcastDialog';
import { InviteDialog } from '../invitations/InviteDialog';
import { Meter } from '../participation/Meter';
import { Badge } from '../ui/badge';
import { PrintDialog, type Print } from '../print/PrintDialog';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { PageSkeleton } from '../ui/loading';
import { NativeSelect } from '../ui/native-select';
import { PageHeader } from '../ui/page-header';
import { SearchInput } from '../ui/search-input';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import { GuestLinkDialog } from './GuestLinkDialog';
import { HelperPickerDialog } from './HelperPickerDialog';
import { HelperRoleDialog, type HelperAction } from './HelperRoleDialog';
import { VolunteerTeam } from './VolunteerTeam';
import { TaskEditorDialog, Templates } from './VolunteerSetup';
import { VolunteerTaskDialog } from './VolunteerTaskDialog';
import { entryName, helpersOf, needsRelease } from './volunteerNames';

const FILTERS = ['all', 'open', 'confirm', 'team'] as const;
type Filter = (typeof FILTERS)[number];
/** Marks a right in the app among the task titles of the filter */
const RIGHT = 'right:';
type Editor = { supplies: boolean; task?: VolunteerTask };

/**
 * The organizer's volunteer plan, built like the seller list: actions on top, one slim bar
 * with the state, filters, and the list. A row opens the shift with its helpers.
 */
export function VolunteerPlanner({
  event,
  vendors,
}: {
  event: PlanningEvent;
  vendors: VendorWithCalculations[];
}) {
  const { t } = useTranslation('volunteers');
  const { t: tPlan } = useTranslation('organizer', { keyPrefix: 'volunteerPlan' });
  const { t: tOrganizer } = useTranslation('organizer', { keyPrefix: 'sellers' });
  const locale = sharedLocale();
  const plan = useQuery(api.volunteers.plan, { eventId: event._id, roster: true });
  const { save, busy } = useVolunteerChange(event._id);
  // In the address: the overview leads to what waits here
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.find((one) => one === params.get('filter')) ?? 'all';
  const setFilter = (next: Filter) =>
    setParams(
      (previous) => {
        const changed = new URLSearchParams(previous);
        if (next === 'all') changed.delete('filter');
        else changed.set('filter', next);
        return changed;
      },
      { replace: true, state: { keepScroll: true } }
    );
  const [printing, setPrinting] = useState<Print | null>(null);
  const [role, setRole] = useState('');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string>();
  const [editor, setEditor] = useState<Editor>();
  /** The message being written: to all, or to the helpers of one task */
  const [broadcast, setBroadcast] = useState<{ open: boolean; tasks?: string[] }>({ open: false });
  const [linkOpen, setLinkOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [helperAction, setHelperAction] = useState<HelperAction | null>(null);
  const now = useNowPassing(plan?.tasks.flatMap((task) => [task.starts, task.ends]) ?? []);
  if (!plan) return <PageSkeleton />;

  const { tasks, entries } = plan;
  const steps = event.features?.feeGroups?.filter((g) => g.assignment === 'shifts').length;
  const entriesOf = (task: VolunteerTask) => entries.filter((entry) => entry.taskId === task.id);
  const nameOf = (entry: VolunteerEntry) => entryName(entry, vendors);
  const has = (task: VolunteerTask, state: EntryState) =>
    entriesOf(task).some((entry) => entryState(entry, task, now) === state);
  const unreleased = (task: VolunteerTask) =>
    task.ends > now &&
    entriesOf(task).some((entry) => needsRelease(entry, task, vendors, event.organizerId));
  const toCheck = (task: VolunteerTask) =>
    unreleased(task) || has(task, 'toConfirm') || has(task, 'toCheck');

  const titles = (supplies: boolean) => [
    ...new Set(tasks.filter((task) => task.supplies === supplies).map((task) => task.title)),
  ];
  // A task renamed or deleted meanwhile filters nothing
  const team = filter === 'team';
  const shownRole =
    tasks.some((task) => task.title === role) || (team && role.startsWith(RIGHT)) ? role : '';
  const wanted = search.trim().toLowerCase();
  const visible = tasks.filter(
    (task) =>
      (filter !== 'open' || (freePlaces(task) > 0 && task.ends > now)) &&
      (filter !== 'confirm' || toCheck(task)) &&
      (!shownRole || task.title === shownRole) &&
      (!wanted || entriesOf(task).some((entry) => nameOf(entry).toLowerCase().includes(wanted)))
  );
  const groups = [
    ...byDay(
      visible.filter((task) => !task.supplies),
      locale
    ).map(({ day, tasks }) => ({ key: day, title: day, icon: Clock, tasks })),
    ...byDay(
      visible.filter((task) => task.supplies),
      locale
    ).map(({ day, tasks }) => ({
      key: `lists ${day}`,
      title: `${t('lists')} · ${day}`,
      icon: ShoppingBasket,
      tasks,
    })),
  ];

  const helpers = helpersOf({ entries, tasks, vendors, ownerId: event.organizerId });
  const shownHelpers = helpers.filter(
    (helper) =>
      (!shownRole ||
        helper.tasks.includes(shownRole) ||
        helper.rights.some((right) => shownRole === RIGHT + right)) &&
      (!wanted || helper.name.toLowerCase().includes(wanted))
  );
  const teamList = (
    <VolunteerTeam
      eventId={event._id}
      helpers={shownHelpers}
      filtered={!!shownRole || !!wanted}
      onRights={setHelperAction}
    />
  );
  const over = event.endDate < now;

  const { taken, free, total } = staffing(tasks);
  const toConfirm = tasks.filter(toCheck).length;
  const opened = tasks.find((task) => task.id === openId);

  const print = () =>
    setPrinting({
      title: t('printTitle'),
      load: async () => {
        const { volunteerPlanFile } = await import('../../lib/volunteerPlanPdf');
        return volunteerPlanFile({ event, plan, nameOf });
      },
    });

  return (
    <div className="page-wide space-y-6 pb-20">
      <PageHeader
        title={t('helpers')}
        actions={
          <div className="flex gap-2 sm:flex-wrap">
            {entries.length > 0 && (
              <Button
                variant="outline"
                aria-label={t('message')}
                onClick={() => setBroadcast({ open: true })}
              >
                <Megaphone />
                <span className="max-sm:sr-only">{t('message')}</span>
              </Button>
            )}
            {tasks.length > 0 && (
              <Button variant="outline" aria-label={t('print')} onClick={print}>
                <Printer />
                <span className="max-sm:sr-only">{t('print')}</span>
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  // An empty plan starts with the proposal below: that is the main action then
                  variant={tasks.length ? 'default' : 'outline'}
                  className="max-sm:flex-1"
                >
                  <Plus /> {t('add')}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setEditor({ supplies: false })}>
                  <Clock className="mr-2 size-4" /> {t('addShift')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setEditor({ supplies: true })}>
                  <ShoppingBasket className="mr-2 size-4" /> {t('addList')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setPickerOpen(true)}>
                  <ShieldCheck className="mr-2 size-4" /> {t('addRights')}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={over} onSelect={() => setInviteOpen(true)}>
                  <Mail className="mr-2 size-4" /> {t('inviteHelper')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
      />

      {tasks.length === 0 ? (
        <>
          <Templates event={event} save={save} busy={busy} />
          {teamList}
        </>
      ) : (
        <>
          <section
            aria-label={t('state')}
            className="flex flex-wrap items-center gap-x-5 gap-y-2.5 rounded-xl border bg-card px-4 py-3 text-sm shadow-xs sm:px-5"
          >
            <Meter
              icon={<Users className="size-4" />}
              taken={taken}
              limit={total}
              unit={t('spots')}
              label={t('state')}
              leftText={t('free', { count: free })}
              fullText={t('full')}
            />
            <div className="flex flex-wrap gap-2 sm:ml-auto">
              {!over && (
                <Button variant="outline" size="sm" onClick={() => setLinkOpen(true)}>
                  <Link2 /> {tPlan('link.button')}
                </Button>
              )}
              {/* Lower fees for helpers are set with the other fees */}
              <Button asChild variant="outline" size="sm">
                <Link to={`/events/view/${event._id}/settings?tab=fees`}>
                  <Gift />
                  {steps ? t('bonusLevels', { count: steps }) : t('bonus')}
                </Link>
              </Button>
            </div>
          </section>

          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <Tabs
              value={filter}
              onValueChange={(value) => setFilter(value as Filter)}
              className="w-full sm:w-auto"
            >
              <TabsList className="flex h-auto w-full justify-start overflow-x-auto scroll-edges *:shrink-0 sm:grid sm:grid-cols-4">
                <TabsTrigger value="all">{t('title')}</TabsTrigger>
                <TabsTrigger value="open">{t('open')}</TabsTrigger>
                <TabsTrigger value="confirm">
                  {t('toCheck')}
                  {toConfirm > 0 && (
                    <span className="rounded-full bg-warning-soft px-1.5 text-[11px] font-semibold tabular-nums text-warning-soft-foreground">
                      {toConfirm}
                    </span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="team">{t('teamTab')}</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
              <NativeSelect
                aria-label={t('filterRole')}
                className="w-full sm:w-52"
                value={shownRole}
                onChange={(e) => setRole(e.target.value)}
              >
                <option value="">{t('allRoles')}</option>
                {[false, true].map(
                  (supplies) =>
                    titles(supplies).length > 0 && (
                      <optgroup key={String(supplies)} label={t(supplies ? 'lists' : 'shifts')}>
                        {titles(supplies).map((title) => (
                          <option key={title}>{title}</option>
                        ))}
                      </optgroup>
                    )
                )}
                {team && (
                  <optgroup label={tOrganizer('roleRights')}>
                    {HELPER_PERMISSIONS.map((right) => (
                      <option key={right} value={RIGHT + right}>
                        {tOrganizer(`roleShort.${right}`)}
                      </option>
                    ))}
                  </optgroup>
                )}
              </NativeSelect>
              <SearchInput
                className="w-full sm:w-60"
                placeholder={t('findHelper')}
                aria-label={t('findHelper')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          {team && teamList}
          {!team && groups.length === 0 && (
            <div className="rounded-xl border bg-card p-12 text-center italic text-muted-foreground">
              {t(
                shownRole || wanted
                  ? 'noneForFilter'
                  : filter === 'open'
                    ? 'noFree'
                    : 'nothingToConfirm'
              )}
            </div>
          )}
          {(team ? [] : groups).map(({ key, title, icon: Icon, tasks }) => (
            <section
              key={key}
              aria-label={title}
              className="overflow-hidden rounded-xl border bg-card shadow-xs"
            >
              <h2 className="flex items-center gap-2 border-b bg-muted/50 px-4 py-2.5 font-sans text-sm font-semibold sm:px-5">
                <Icon className="size-4 text-muted-foreground" />
                {title}
              </h2>
              <ul className="divide-y">
                {tasks.map((task) => (
                  <li key={task.id}>
                    <TaskRow
                      task={task}
                      time={taskTime(task, locale)}
                      over={task.ends <= now}
                      names={entriesOf(task).map(nameOf)}
                      badge={
                        unreleased(task)
                          ? t('toRelease')
                          : has(task, 'toConfirm')
                            ? t('toConfirm')
                            : has(task, 'toCheck')
                              ? t(task.supplies ? 'broughtOpen' : 'attendedOpen')
                              : undefined
                      }
                      onOpen={() => setOpenId(task.id)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}

      <PrintDialog print={printing} onClose={() => setPrinting(null)} />
      {opened && (
        <VolunteerTaskDialog
          event={event}
          task={opened}
          entries={entriesOf(opened)}
          vendors={vendors}
          now={now}
          save={save}
          busy={busy}
          onClose={() => setOpenId(undefined)}
          onEdit={() => {
            setOpenId(undefined);
            setEditor({ supplies: opened.supplies, task: opened });
          }}
          onMessage={() => {
            setOpenId(undefined);
            setBroadcast({ open: true, tasks: [opened.id] });
          }}
        />
      )}
      {linkOpen && (
        <GuestLinkDialog
          event={event}
          tasks={tasks}
          save={save}
          busy={busy}
          onClose={() => setLinkOpen(false)}
        />
      )}
      {editor && (
        <TaskEditorDialog
          event={event}
          save={save}
          busy={busy}
          {...editor}
          onClose={() => setEditor(undefined)}
        />
      )}
      <HelperPickerDialog
        vendors={vendors}
        ownerId={event.organizerId}
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onPick={(vendor) => {
          setPickerOpen(false);
          setHelperAction({ mode: 'add', vendor });
        }}
      />
      <HelperRoleDialog
        eventId={event._id}
        action={helperAction}
        onActionChange={setHelperAction}
      />
      <InviteDialog
        eventId={event._id}
        vendors={vendors}
        initialRole="helper"
        open={inviteOpen}
        onOpenChange={setInviteOpen}
      />
      <BroadcastDialog
        eventId={event._id}
        initialAudience={broadcast.tasks ? 'helpers' : 'volunteers'}
        initialTasks={broadcast.tasks}
        open={broadcast.open}
        onOpenChange={(open) => setBroadcast((current) => ({ ...current, open }))}
      />
    </div>
  );
}

function TaskRow({
  task,
  time,
  over,
  names,
  badge,
  onOpen,
}: {
  task: VolunteerTask;
  time: string;
  /** Free places of a shift that is over are no news */
  over: boolean;
  names: string[];
  /** What the organizer has to do for it */
  badge?: string;
  onOpen: () => void;
}) {
  const { t } = useTranslation('volunteers');
  const { t: tPlan } = useTranslation('organizer', { keyPrefix: 'volunteerPlan' });
  const free = freePlaces(task);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:gap-4 sm:px-5"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-4">
        <span className="shrink-0 tabular-nums text-muted-foreground max-sm:order-2 max-sm:text-xs sm:w-28">
          {time}
        </span>
        <span className="min-w-0 max-sm:contents">
          <span className="block break-words font-medium max-sm:order-1">
            {task.title}
            {task.permissions.length > 0 && (
              <ShieldCheck
                role="img"
                aria-label={t('hasRights')}
                className="ml-1.5 inline size-3.5 align-[-2px] text-muted-foreground"
              />
            )}
            {task.external && (
              <Link2
                role="img"
                aria-label={tPlan('isExternal')}
                className="ml-1.5 inline size-3.5 align-[-2px] text-muted-foreground"
              />
            )}
            {!task.sellers && (
              <EyeOff
                role="img"
                aria-label={tPlan('notForSellers')}
                className="ml-1.5 inline size-3.5 align-[-2px] text-muted-foreground"
              />
            )}
          </span>
          <span className="block break-words text-xs text-muted-foreground max-sm:order-3">
            {names.length ? names.join(', ') : t('nobody')}
          </span>
        </span>
      </span>
      {badge && (
        <Badge variant="warning" className="max-sm:hidden">
          {badge}
        </Badge>
      )}
      <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
        <span className="tabular-nums text-muted-foreground">
          {task.taken} / {task.taken + free}
        </span>
        {(!over || !free) && (
          <Badge variant={free ? 'info' : 'success'} className="sm:min-w-16">
            {free ? t('free', { count: free }) : t('full')}
          </Badge>
        )}
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" />
    </button>
  );
}
