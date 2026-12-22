import { CalendarDays, ChevronDown, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import { toLocalValue, localTime } from '../../lib/eventDates';
import { formatBerlinRange, formatBerlinDate, formatBerlinTime } from '../../shared/berlinTime';
import {
  copyTasks,
  splitTask,
  suggestedTasks,
  type VolunteerAction,
  type TaskDetails,
  type PlanningEvent,
  type VolunteerTask,
  type Reward,
} from '../../shared/volunteers';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { NativeSelect } from '../ui/native-select';

type Save = (action: VolunteerAction) => Promise<boolean>;
type Props = { event: PlanningEvent; save: Save };

export function TaskEditor({
  event,
  save,
  task,
  supplies,
  preset,
  cancel,
}: Props & {
  task?: VolunteerTask;
  preset?: { title: string; variants: [string, number][] };
  supplies: boolean;
  cancel: () => void;
}) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteers' });
  const [variants, setVariants] = useState(
    () => preset?.variants ?? Object.entries(task?.variants ?? {})
  );
  const [capacity, setCapacity] = useState<number | undefined>(task?.capacity);
  const sum = variants.reduce((total, [, limit]) => total + limit, 0);
  const places = capacity ?? (variants.length ? Math.min(999, sum) : 4);
  const locked = !!task?.taken;
  const [minutes, setMinutes] = useState(0);
  return (
    <form
      className="grid gap-4 rounded-xl border bg-card p-4 shadow-xs sm:grid-cols-2 sm:p-5 [&_label]:grid [&_label]:gap-1.5"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const read = (key: string) => String(form.get(key) ?? '').trim();
        const data: TaskDetails = {
          title: read('title'),
          instructions: read('instructions'),
          capacity: Number(read('capacity')),
          starts: locked ? task.starts : localTime(read('starts')),
          ends: locked ? task.ends : localTime(read('ends')),
          supplies,
          variants: Object.fromEntries(variants.map(([v, n]) => [v.trim(), n])),
        };
        const tasks = minutes ? splitTask(data, minutes) : [data];
        if (
          !tasks.length ||
          !data.title ||
          data.ends <= data.starts ||
          variants.some(([v]) => !v.trim()) ||
          Object.keys(data.variants).length !== variants.length
        ) {
          toast.error(t('invalid'));
          return;
        }
        if (await save(task ? { type: 'edit', id: task.id, task: data } : { type: 'add', tasks }))
          cancel();
      }}
    >
      <label>
        {t(supplies ? 'listTitle' : 'name')}
        <Input
          required
          name="title"
          placeholder={t(supplies ? 'listExample' : 'shiftExample')}
          maxLength={100}
          defaultValue={task?.title ?? preset?.title}
        />
      </label>
      <label>
        {t(supplies ? 'quantity' : minutes ? 'perShift' : 'capacity')}
        <Input
          type="number"
          name="capacity"
          required
          min={task?.taken || 1}
          max={999}
          value={places || ''}
          onChange={(e) => setCapacity(Number(e.target.value))}
        />
      </label>
      <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
        <label className="min-w-0">
          {t(supplies ? 'deliveryFrom' : 'from')}
          <Input
            type="datetime-local"
            name="starts"
            required
            disabled={locked}
            defaultValue={toLocalValue(task?.starts ?? event.startDate)}
          />
        </label>
        <label className="min-w-0">
          {t(supplies ? 'deliveryUntil' : 'until')}
          <Input
            type="datetime-local"
            name="ends"
            required
            disabled={locked}
            defaultValue={toLocalValue(task?.ends ?? event.endDate)}
          />
        </label>
      </div>
      {locked && <p className="text-muted-foreground sm:col-span-2">{t('locked')}</p>}
      {supplies && (
        <fieldset disabled={locked} className="space-y-2 sm:col-span-2">
          {variants.map(([name, limit], i) => (
            <div key={i} className="flex items-end gap-2">
              <label className="min-w-0 flex-1">
                {t('variety')}
                <Input
                  value={name}
                  required
                  maxLength={100}
                  onChange={(e) =>
                    setVariants(variants.map((v, j) => (i === j ? [e.target.value, limit] : v)))
                  }
                />
              </label>
              <label className="w-24">
                {t('limit')}
                <Input
                  value={limit || ''}
                  required
                  type="number"
                  min={1}
                  max={999}
                  onChange={(e) =>
                    setVariants(
                      variants.map((v, j) => (i === j ? [name, Number(e.target.value)] : v))
                    )
                  }
                />
              </label>
              <Button
                type="button"
                variant="outline"
                aria-label={t('remove')}
                onClick={() => setVariants(variants.filter((_, j) => i !== j))}
              >
                ×
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            disabled={variants.length >= 50}
            onClick={() => setVariants([...variants, ['', 5]])}
          >
            <Plus /> {t('more')}
          </Button>
        </fieldset>
      )}
      {!supplies && !task && <Duration minutes={minutes} onChange={setMinutes} />}
      {!!variants.length && !task && (
        <p className="text-xs text-muted-foreground sm:col-span-2">{t('totalHint')}</p>
      )}
      <label className={supplies || task ? 'sm:col-span-2' : undefined}>
        {t(supplies ? 'listNote' : 'note')}
        <Input name="instructions" maxLength={500} defaultValue={task?.instructions} />
      </label>

      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit">{t('save')}</Button>
        <Button type="button" variant="outline" onClick={cancel}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

export function Templates({
  event,
  save,
  existing,
  hasRewards,
  onAdd,
}: Props & { existing: number; hasRewards: boolean; onAdd: () => void }) {
  const { t, i18n } = useTranslation('events', { keyPrefix: 'volunteers' });
  const events = useQuery(api.events.getMyEvents, { includePast: true });
  const [source, setSource] = useState('');
  const [excluded, setExcluded] = useState<number[]>([]);
  const [capacities, setCapacities] = useState<Record<number, number>>({});
  const sources = existing
    ? []
    : (events?.filter((e) => e._id !== event._id && e.organizerId === event.organizerId) ?? []);
  const previous = sources.find((e) => e._id === source);
  const plan = useQuery(api.volunteers.plan, previous ? { eventId: previous._id } : 'skip');
  const [minutes, setMinutes] = useState(0);
  const base = previous
    ? plan
      ? copyTasks(plan, previous.startDate, event.startDate)
      : []
    : suggestedTasks(event, {
        setup: t('setup'),
        intake: t('intake'),
        checkout: t('checkout'),
        pickup: t('pickup'),
        cafe: t('cafe'),
        cleanup: t('cleanup'),
      });
  const batches = base.map((original, i) => {
    const row = { ...original, capacity: capacities[i] ?? original.capacity };
    return minutes && !row.supplies ? splitTask(row, minutes) : [row];
  });
  const selected = batches.filter((_, i) => !excluded.includes(i));
  const tasks = selected.flat();
  const invalid = tasks.some(
    ({ capacity }) => !Number.isInteger(capacity) || capacity < 1 || capacity > 999
  );
  const locale = i18n.language.startsWith('en') ? 'en' : 'de';
  const date = formatBerlinDate(event.startDate, locale);
  const sameDay = base.every(
    (row) =>
      formatBerlinDate(row.starts, locale) === date && formatBerlinDate(row.ends, locale) === date
  );
  const tooMany = selected.some((batch) => !batch.length) || tasks.length + existing > 250;
  const rules = plan?.rewards.flatMap((rule) => {
    const old = previous?.features?.feeGroups?.find((g) => g.id === rule.groupId);
    const match = event.features?.feeGroups?.find(
      (g) =>
        g.assignment !== 'selfDeclared' && g.label === old?.label && g.commission === old.commission
    );
    return match ? [{ ...rule, groupId: match.id }] : [];
  });
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:px-5">
        <details className="group/options min-w-0 flex-1 open:max-sm:basis-full">
          <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 font-medium">
            <span className="min-w-0 break-words">
              {previous?.title ?? t(sources.length ? 'options' : 'duration')}
              {!!minutes && ' · ' + t('durationLabel', { minutes })}
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground group-open/options:rotate-180" />
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 [&_label]:grid [&_label]:gap-1">
            {!!sources.length && (
              <label className="min-w-0">
                {t('template')}
                <NativeSelect
                  value={source}
                  onChange={(e) => {
                    setSource(e.target.value);
                    setCapacities({});
                    setExcluded([]);
                  }}
                >
                  <option value="">{t('suggested')}</option>
                  {sources.map((e) => (
                    <option key={e._id} value={e._id}>
                      {e.title} · {new Date(e.startDate).getFullYear()}
                    </option>
                  ))}
                </NativeSelect>
              </label>
            )}
            <Duration minutes={minutes} onChange={setMinutes} />
          </div>
        </details>
        <Button type="button" variant="outline" size="sm" onClick={onAdd}>
          <Plus />
          {t('add')}
        </Button>
      </div>
      {!!base.length && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-y bg-muted/50 px-4 py-2 text-xs font-medium sm:px-5">
          <span className="flex items-center gap-2 max-sm:w-full">
            <CalendarDays className="size-4 text-primary" />
            {sameDay ? date : t('preview')}
          </span>
          <button
            type="button"
            className="text-primary hover:underline sm:ml-auto sm:mr-4"
            onClick={() => setExcluded(selected.length ? base.map((_, i) => i) : [])}
          >
            {t(selected.length ? 'clearAll' : 'selectAll')}
          </button>
          <span className="min-w-16 text-center">{t(minutes ? 'perShift' : 'spots')}</span>
        </div>
      )}
      <div className="divide-y px-4 sm:px-5">
        {base.map((row, i) => {
          const checked = !excluded.includes(i);
          return (
            <div key={i} className="flex items-center gap-2 py-2">
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-primary"
                  checked={checked}
                  onChange={(e) =>
                    setExcluded(
                      e.target.checked ? excluded.filter((n) => n !== i) : [...excluded, i]
                    )
                  }
                />
                <span className="grid min-w-0 flex-1 items-center sm:grid-cols-2">
                  <span
                    className={
                      checked ? 'break-words font-medium' : 'break-words text-muted-foreground'
                    }
                  >
                    {row.title}
                  </span>
                  <span className="text-xs tabular-nums text-muted-foreground sm:text-sm">
                    {sameDay
                      ? formatBerlinTime(row.starts) + '–' + formatBerlinTime(row.ends)
                      : formatBerlinRange(row.starts, row.ends, locale)}
                  </span>
                </span>
              </label>
              {batches[i].length > 1 && (
                <span className="text-xs text-muted-foreground">{batches[i].length} ×</span>
              )}
              <Input
                type="number"
                min={1}
                max={999}
                disabled={!checked}
                aria-label={row.title + ' · ' + t(minutes && !row.supplies ? 'perShift' : 'spots')}
                className="h-8 w-16 px-2 text-center"
                value={(capacities[i] ?? row.capacity) || ''}
                onChange={(e) => setCapacities({ ...capacities, [i]: Number(e.target.value) })}
              />
            </div>
          );
        })}
      </div>
      <div className="space-y-2 border-t bg-muted/30 p-4 sm:px-5">
        {previous && plan && !base.length && <p>{t('empty')}</p>}
        {hasRewards && previous && <p>{t('keepBonus')}</p>}
        {!hasRewards && !!rules?.length && (
          <p>
            {t('bonus')} · {rules.length}
          </p>
        )}
        {!hasRewards && rules?.length !== plan?.rewards.length && <p>{t('missing')}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <strong aria-live="polite">
            {t('summary', {
              count: tasks.length,
              places: t('places', { count: tasks.reduce((sum, row) => sum + row.capacity, 0) }),
            })}
          </strong>
          <Button
            disabled={!tasks.length || tooMany || invalid}
            className="h-auto whitespace-normal max-sm:w-full"
            onClick={() => void save({ type: 'add', tasks, rules: hasRewards ? undefined : rules })}
          >
            {previous ? t('copy') : t('generate')}
          </Button>
        </div>
        {invalid && <p role="alert">{t('invalidCapacity')}</p>}
        {tooMany && <p role="alert">{t('tooMany')}</p>}
      </div>
    </Card>
  );
}

export function Rewards({ event, save, rules }: Props & { rules: Reward[] }) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteers' });
  const groups = event.features?.feeGroups?.filter((g) => g.assignment !== 'selfDeclared') ?? [];
  const [rows, setRows] = useState(rules);
  function patch(index: number, value: Partial<Reward>) {
    setRows(rows.map((r, j) => (index === j ? { ...r, ...value } : r)));
  }
  return (
    <form
      className="space-y-3 rounded-xl border bg-card p-4 shadow-xs"
      onSubmit={(e) => {
        e.preventDefault();
        void save({ type: 'rewards', rules: rows });
      }}
    >
      <p>{t('bonusHint')}</p>
      {!groups.length && (
        <p>
          {t('groupHint')}{' '}
          <Link
            className="text-primary underline"
            to={`/events/view/${event._id}/settings?tab=fees`}
          >
            {t('fees')}
          </Link>
        </p>
      )}
      {rows.map((r, i) => (
        <div className="flex flex-wrap items-end gap-2" key={i}>
          <label>
            {t('kind')}
            <NativeSelect
              value={String(r.supplies)}
              onChange={(e) => patch(i, { supplies: e.target.value === 'true' })}
            >
              <option value="false">{t('shifts')}</option>
              <option value="true">{t('lists')}</option>
            </NativeSelect>
          </label>
          <label className="w-24">
            {t('threshold')}
            <Input
              type="number"
              required
              min={1}
              max={250}
              value={r.minimum || ''}
              onChange={(e) => patch(i, { minimum: Number(e.target.value) })}
            />
          </label>
          <label className="min-w-40 flex-1">
            {t('group')}
            <NativeSelect
              required
              value={groups.some((g) => g.id === r.groupId) ? r.groupId : ''}
              onChange={(e) => patch(i, { groupId: e.target.value })}
            >
              <option value="">—</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label} · {g.commission}%
                </option>
              ))}
            </NativeSelect>
          </label>
          <Button
            type="button"
            variant="outline"
            onClick={() => setRows(rows.filter((_, j) => j !== i))}
          >
            {t('remove')}
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {!!groups.length && (
          <Button
            type="button"
            disabled={rows.length >= 16}
            variant="outline"
            onClick={() =>
              setRows([
                ...rows,
                {
                  supplies: false,
                  minimum:
                    1 + Math.max(0, ...rows.filter((r) => !r.supplies).map((r) => r.minimum)),
                  groupId: groups[0].id,
                },
              ])
            }
          >
            + {t('rule')}
          </Button>
        )}
        {(!!rules.length || !!rows.length) && <Button>{t('save')}</Button>}
      </div>
    </form>
  );
}

function Duration({ minutes, onChange }: { minutes: number; onChange: (minutes: number) => void }) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteers' });
  return (
    <label>
      {t('minutes')}
      <NativeSelect value={minutes} onChange={(e) => onChange(Number(e.target.value))}>
        <option value={0}>{t('keep')}</option>
        {[30, 60, 90, 120, 180].map((n) => (
          <option key={n}>{n}</option>
        ))}
      </NativeSelect>
    </label>
  );
}
