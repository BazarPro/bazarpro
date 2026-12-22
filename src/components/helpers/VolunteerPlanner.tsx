import { Fragment, useRef, useState } from 'react';
import {
  CakeSlice,
  GlassWater,
  Plus,
  CalendarDays,
  ChevronDown,
  Check,
  Gift,
  ShoppingBasket,
  Clock,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useNowPassing } from '../../hooks/useNowPassing';
import { api } from '../../lib/api/functions';
import { useMutation, useQuery } from '../../lib/api/react';
import type { VendorWithCalculations } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { formatBerlinRange, formatBerlinDate, formatBerlinTime } from '../../shared/berlinTime';
import type {
  PlanningEvent,
  VolunteerAction,
  VolunteerEntry,
  VolunteerTask,
} from '../../shared/volunteers';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { NativeSelect } from '../ui/native-select';
import { Input } from '../ui/input';
import { ConfirmDialog } from '../ui/confirm-dialog';
import { Rewards, TaskEditor, Templates } from './VolunteerSetup';

type Props = { event: PlanningEvent; vendors?: VendorWithCalculations[] };
export function VolunteerPlanner({ event, vendors }: Props) {
  const { t, i18n } = useTranslation('events', { keyPrefix: 'volunteers' });
  const plan = useQuery(api.volunteers.plan, { eventId: event._id, roster: vendors !== undefined });
  const change = useMutation(api.volunteers.change);
  const [expanded, setExpanded] = useState(false);
  const [section, setSection] = useState<'shifts' | 'lists' | 'bonus'>('shifts');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<'all' | 'open' | 'mine'>('all');
  const [preset, setPreset] = useState<'cake' | 'drinks'>();
  const root = useRef<HTMLFieldSetElement>(null);
  const day = (time: number) =>
    formatBerlinDate(time, i18n.language.startsWith('en') ? 'en' : 'de');
  const presets = {
    cake: [
      [t('fruit'), 3],
      [t('chocolate'), 3],
    ],
    drinks: [
      [t('water'), 6],
      [t('juice'), 6],
    ],
  } satisfies Record<string, [string, number][]>;
  const [editors, setEditors] = useState<{ shifts?: string; lists?: string }>({});
  const now = useNowPassing(plan?.tasks.map((task) => task.starts) ?? []);
  const manager = vendors !== undefined;
  if (!plan || (!manager && !plan.tasks.length)) return null;
  async function save(action: VolunteerAction) {
    if (busy) return false;
    setBusy(true);
    try {
      await change({ eventId: event._id, action });
      if (action.type === 'add' && action.tasks.every((task) => task.supplies)) setSection('lists');
      if (action.type === 'add') {
        setFilter('all');
        root.current?.scrollIntoView?.({ block: 'start' });
      }
      toast.success(t('saved'));
      return true;
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const mine = plan.tasks.filter((task) => plan.entries.some((e) => e.taskId === task.id));
  const content = (
    <fieldset
      ref={root}
      aria-label={t('title')}
      disabled={busy}
      className={manager ? 'min-w-0 scroll-mt-24 space-y-4 text-sm' : 'min-w-0 space-y-4 px-4 pb-4'}
    >
      {manager && (
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
          {(['shifts', 'lists', 'bonus'] as const).map((key) => {
            const Icon = key === 'shifts' ? Clock : key === 'lists' ? ShoppingBasket : Gift;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={section === key}
                className="flex flex-col items-center justify-center gap-1 rounded-lg py-2 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-sm sm:flex-row sm:gap-2 sm:text-sm"
                onClick={() => {
                  setSection(key);
                  setFilter('all');
                }}
              >
                <Icon className="size-4" />
                {t(key)}
                {key === 'bonus' && !!plan.rewards.length && ' · ' + plan.rewards.length}
              </button>
            );
          })}
        </div>
      )}
      {!manager && !!plan.rewards.length && (
        <div className="rounded-lg bg-muted/50 p-3">
          <strong>{t('bonus')}</strong>
          {plan.rewards.map((r) => {
            const group = event.features?.feeGroups?.find((g) => g.id === r.groupId);
            return (
              group && (
                <p key={String(r.supplies) + r.minimum}>
                  {t(r.supplies ? 'lists' : 'shifts')} ≥ {r.minimum} · {group.label} (
                  {group.commission} %)
                </p>
              )
            );
          })}
          <p className="text-xs text-muted-foreground">{t('bonusHint')}</p>
        </div>
      )}
      {!manager && (
        <div className="flex flex-wrap gap-3">
          {(['open', 'mine'] as const).map((f) => (
            <label key={f} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={filter === f}
                onChange={() => setFilter(filter === f ? 'all' : f)}
              />
              {t(f)}
            </label>
          ))}
        </div>
      )}
      {[false, true].map((supplies) => {
        const key = supplies ? 'lists' : 'shifts';
        const editing = editors[key];
        const setEditing = (value?: string) =>
          setEditors((current) => ({ ...current, [key]: value }));
        const tasks = plan.tasks.filter((task) => task.supplies === supplies);
        if (!manager && !tasks.length) return null;
        const taken = tasks.reduce((n, row) => n + row.taken, 0);
        const total = taken + tasks.reduce((n, row) => n + freePlaces(row), 0);
        const visible = tasks.filter((task) =>
          filter === 'mine'
            ? mine.includes(task)
            : filter === 'all' || (available(task) && (manager || task.starts > now))
        );
        return (
          <section key={key} hidden={manager && section !== key} className="space-y-3">
            {!manager && (
              <h4 className="font-semibold">
                {t(key)} · {taken}/{total}
              </h4>
            )}
            {manager && (!!tasks.length || editing === key) && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">
                  {editing === key ? t(supplies ? 'list' : 'add') : t(key)}
                </h2>
                {editing !== key && (
                  <Button
                    variant={editing === 'presets' ? 'outline' : 'default'}
                    size="sm"
                    onClick={() => {
                      setEditing(supplies ? (editing === 'presets' ? undefined : 'presets') : key);
                    }}
                  >
                    {editing !== 'presets' && <Plus />}
                    {t(editing === 'presets' ? 'cancel' : supplies ? 'list' : 'add')}
                  </Button>
                )}
              </div>
            )}
            {manager && !!tasks.length && (
              <Card className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>{t('staffed', { taken, total })}</strong>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      className="size-4 accent-primary"
                      type="checkbox"
                      checked={filter === 'open'}
                      onChange={(e) => setFilter(e.target.checked ? 'open' : 'all')}
                    />
                    {t('open')}
                  </label>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: (total ? (taken / total) * 100 : 0) + '%' }}
                  />
                </div>
              </Card>
            )}
            {manager && editing === key && (
              <TaskEditor
                event={event}
                preset={
                  supplies && preset ? { title: t(preset), variants: presets[preset] } : undefined
                }
                supplies={supplies}
                save={save}
                cancel={() => setEditing(undefined)}
              />
            )}
            {manager && supplies && (!tasks.length || editing === 'presets') && editing !== key && (
              <div className="grid gap-3 sm:grid-cols-3">
                {(['cake', 'drinks', 'custom'] as const).map((kind) => {
                  const Icon = kind === 'cake' ? CakeSlice : kind === 'drinks' ? GlassWater : Plus;
                  return (
                    <button
                      key={kind}
                      type="button"
                      className="flex items-center gap-3 rounded-xl border bg-card p-4 text-left font-semibold hover:border-primary hover:bg-muted/50"
                      onClick={() => {
                        setPreset(kind === 'custom' ? undefined : kind);
                        setEditing(key);
                      }}
                    >
                      <Icon className="size-5 shrink-0 text-primary" />
                      <span>
                        {t(kind)}
                        <span className="mt-1 block text-xs font-normal text-muted-foreground">
                          {kind === 'custom'
                            ? t('blank')
                            : presets[kind].map(([name, n]) => n + ' × ' + name).join(' · ')}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {manager && !supplies && !tasks.length && (
              <div hidden={editing === key}>
                <Templates
                  key={plan.tasks.length ? 'append' : 'empty'}
                  event={event}
                  save={save}
                  onAdd={() => setEditing(key)}
                  existing={plan.tasks.length}
                  hasRewards={!!plan.rewards.length}
                />
              </div>
            )}

            {visible.map((task, index) => (
              <Fragment key={task.id}>
                {(!index || day(visible[index - 1].starts) !== day(task.starts)) && (
                  <h4 className="flex items-center gap-2 pt-1 text-sm font-semibold">
                    <CalendarDays className="size-4 text-primary" />
                    {day(task.starts)}
                  </h4>
                )}
                {editing === task.id ? (
                  <TaskEditor
                    key={task.id}
                    event={event}
                    save={save}
                    task={task}
                    supplies={supplies}
                    cancel={() => setEditing(undefined)}
                  />
                ) : (
                  <TaskRow
                    key={task.id}
                    event={event}
                    vendors={vendors}
                    task={task}
                    entries={plan.entries.filter((e) => e.taskId === task.id)}
                    save={save}
                    edit={() => setEditing(task.id)}
                    started={task.starts <= now}
                    overlap={
                      !manager &&
                      !supplies &&
                      mine.some(
                        (other) =>
                          !other.supplies && other.starts < task.ends && task.starts < other.ends
                      )
                    }
                  />
                )}
              </Fragment>
            ))}
            {!visible.length && !!tasks.length && (
              <p>{t(filter === 'open' ? 'noFree' : 'empty')}</p>
            )}
          </section>
        );
      })}
      {manager && (
        <section hidden={section !== 'bonus'}>
          <Rewards
            key={JSON.stringify(plan.rewards)}
            rules={plan.rewards}
            event={event}
            save={save}
          />
        </section>
      )}
      {manager && section === 'shifts' && (
        <p className="text-xs text-muted-foreground">{t('help')}</p>
      )}
    </fieldset>
  );
  if (manager) return content;
  return (
    <details className="group/plan my-3 rounded-xl border bg-card text-sm">
      <summary
        onClick={() => setExpanded(true)}
        className="flex cursor-pointer list-none items-center gap-2 p-4 font-semibold"
      >
        <CalendarDays className="size-5 shrink-0 text-primary" />
        {t('title')}
        <span className="ml-auto text-xs font-normal text-muted-foreground">
          {t('mine')} · {mine.length}
        </span>
        <ChevronDown className="size-4 group-open/plan:rotate-180" />
      </summary>
      {expanded && content}
    </details>
  );
}

function freePlaces(task: VolunteerTask) {
  const variants = Object.keys(task.variants);
  const total = task.capacity - task.taken;
  return variants.length
    ? Math.min(
        total,
        variants.reduce(
          (n, v) => n + task.variants[v] - (Object.hasOwn(task.counts, v) ? task.counts[v] : 0),
          0
        )
      )
    : total;
}

function available(task: VolunteerTask) {
  return freePlaces(task) > 0;
}

function TaskRow({
  vendors,
  task,
  entries,
  save,
  edit,
  started,
  overlap,
}: Props & {
  task: VolunteerTask;
  entries: VolunteerEntry[];
  save: (a: VolunteerAction) => Promise<boolean>;
  edit: () => void;
  started: boolean;
  overlap: boolean;
}) {
  const { t, i18n } = useTranslation('events', { keyPrefix: 'volunteers' });
  const [search, setSearch] = useState('');
  const [external, setExternal] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const matches = (expanded ? vendors : undefined)?.filter(
    (v) =>
      !v.excluded &&
      !entries.some((e) => e.userId === v._id) &&
      (!search ||
        v.name?.toLowerCase().includes(search.toLowerCase()) ||
        String(v.sellerNumber) === search)
  );
  const variants = Object.entries(task.variants);
  const taken = (v: string) => (Object.hasOwn(task.counts, v) ? task.counts[v] : 0);
  const date =
    formatBerlinDate(task.starts) === formatBerlinDate(task.ends)
      ? formatBerlinTime(task.starts) + '–' + formatBerlinTime(task.ends)
      : formatBerlinRange(task.starts, task.ends, i18n.language.startsWith('en') ? 'en' : 'de');
  const joined = !vendors && entries.length > 0;
  const open = available(task);
  return (
    <details className="group/task rounded-xl border bg-card shadow-xs">
      <summary
        onClick={() => setExpanded(true)}
        className="flex cursor-pointer list-none items-center gap-2 p-4"
      >
        <span className="min-w-0 flex-1 break-words">
          <span className="font-medium">{task.title}</span>
          <span className="block text-xs text-muted-foreground">{date}</span>
        </span>
        <span
          className={`shrink-0 rounded-md px-2 py-1 text-xs font-medium tabular-nums ${open && !joined ? 'bg-primary/10 text-primary' : 'bg-muted'}`}
        >
          {joined ? (
            <>
              <Check className="inline size-3" /> {t(entries[0].confirmed ? 'done' : 'signed')}
            </>
          ) : (
            task.taken +
            '/' +
            (task.taken + freePlaces(task)) +
            ' · ' +
            (open ? t('free', { n: freePlaces(task) }) : t('full'))
          )}
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground group-open/task:rotate-180" />
      </summary>
      {expanded && (
        <div className="space-y-3 px-3 pb-3">
          {task.instructions && <p className="break-words">{task.instructions}</p>}
          {variants.map(([v, n]) => (
            <p key={v}>
              {v} · {taken(v)}/{n}
            </p>
          ))}
          {entries.map((e) => {
            const vendor = vendors?.find((v) => v._id === e.userId);
            return (
              <div key={e.id} className="flex flex-wrap items-center gap-2 border-t pt-2">
                <span className="mr-auto break-words">
                  {vendors
                    ? (e.guest ?? [vendor?.sellerNumber, vendor?.name ?? vendor?.email].join(' '))
                    : t(e.confirmed ? 'done' : 'signed')}{' '}
                  {e.variant}
                </span>
                {vendors && (
                  <Button
                    size="sm"
                    variant={e.confirmed ? 'secondary' : 'outline'}
                    onClick={() =>
                      void save({ type: 'confirm', id: e.id, confirmed: !e.confirmed })
                    }
                  >
                    {t(e.confirmed ? 'undo' : task.supplies ? 'delivered' : 'confirm')}
                  </Button>
                )}
                {!e.confirmed && (vendors || !started) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void save({ type: 'leave', id: e.id })}
                  >
                    {t('leave')}
                  </Button>
                )}
              </div>
            );
          })}
          {!vendors && !joined && (started || overlap) && (
            <p>{t(started ? 'started' : 'overlap')}</p>
          )}
          {open && (vendors || (!started && !joined && !overlap)) && (
            <form
              className="space-y-2 border-t pt-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const data = new FormData(form);
                const value = (key: string) => String(data.get(key) ?? '').trim() || undefined;
                const guest = value('guest');
                if (external && !guest) return;
                if (
                  await save({
                    type: 'join',
                    id: task.id,
                    seller: value('seller'),
                    guest,
                    variant: value('variant'),
                  })
                ) {
                  form.reset();
                  setSearch('');
                  setExternal(false);
                }
              }}
            >
              {vendors && (
                <>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={external}
                      onChange={(e) => setExternal(e.target.checked)}
                    />
                    {t('guest')}
                  </label>
                  {external ? (
                    <Input
                      name="guest"
                      aria-label={t('guestName')}
                      placeholder={t('guestName')}
                      required
                      maxLength={100}
                    />
                  ) : (
                    <>
                      <Input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        aria-label={t('search')}
                        placeholder={t('search')}
                      />
                      <NativeSelect name="seller" required aria-label={t('seller')} defaultValue="">
                        <option value="">{t(matches?.length ? 'seller' : 'noMatches')}</option>
                        {matches?.map((v) => (
                          <option key={v._id} value={v._id}>
                            {v.sellerNumber} {v.name ?? v.email}
                          </option>
                        ))}
                      </NativeSelect>
                    </>
                  )}
                </>
              )}
              {!!variants.length && (
                <NativeSelect name="variant" required aria-label={t('variety')} defaultValue="">
                  <option value="">{t('variety')}</option>
                  {variants.map(([v, n]) => (
                    <option key={v} disabled={taken(v) >= n}>
                      {v}
                    </option>
                  ))}
                </NativeSelect>
              )}
              <Button size="sm" type="submit">
                {t(vendors ? 'assign' : 'join')}
              </Button>
            </form>
          )}
          {vendors && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={edit}>
                {t('edit')}
              </Button>
              {!entries.length && (
                <ConfirmDialog
                  trigger={
                    <Button variant="ghost" size="sm">
                      {t('delete')}
                    </Button>
                  }
                  title={task.title}
                  description={date}
                  confirmLabel={t('delete')}
                  destructive
                  onConfirm={() => void save({ type: 'delete', id: task.id })}
                />
              )}
            </div>
          )}
        </div>
      )}
    </details>
  );
}
