import { useId, useState } from 'react';
import { CakeSlice, GlassWater, ListPlus, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { SaveVolunteerChange } from '../../hooks/useVolunteerChange';
import { sharedLocale } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import { localTime, toLocalValue } from '../../lib/eventDates';
import { formatBerlinDate, formatBerlinRange } from '../../shared/berlinTime';
import {
  copyTasks,
  splitTask,
  suggestedTasks,
  taskTime,
  type PlanningEvent,
  type Reward,
  type TaskDetails,
  type VolunteerTask,
} from '../../shared/volunteers';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { NativeSelect } from '../ui/native-select';

type Props = { event: PlanningEvent; save: SaveVolunteerChange; busy: boolean };

/** Label above its field */
const field = 'grid gap-1.5 text-sm font-medium';

const PRESETS = {
  cake: {
    icon: CakeSlice,
    variants: [
      ['fruit', 3],
      ['chocolate', 3],
    ],
  },
  drinks: {
    icon: GlassWater,
    variants: [
      ['water', 6],
      ['juice', 6],
    ],
  },
  custom: { icon: ListPlus, variants: [] },
} as const;
type Preset = keyof typeof PRESETS;

/** Creates or changes a shift or a supply list. */
export function TaskEditorDialog({
  event,
  save,
  busy,
  task,
  supplies,
  onClose,
}: Props & { task?: VolunteerTask; supplies: boolean; onClose: () => void }) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteers' });
  const [preset, setPreset] = useState<Preset>('custom');
  const [title, setTitle] = useState(task?.title ?? '');
  const [variants, setVariants] = useState<[string, number][]>(() =>
    Object.entries(task?.variants ?? {})
  );
  const [capacity, setCapacity] = useState<number | undefined>(task?.capacity);
  const [minutes, setMinutes] = useState(0);
  const sum = variants.reduce((total, [, limit]) => total + limit, 0);
  const places = capacity ?? (variants.length ? Math.min(999, sum) : 4);
  const locked = !!task?.taken;

  const choosePreset = (next: Preset) => {
    setPreset(next);
    setTitle(next === 'custom' ? '' : t(next));
    setVariants(PRESETS[next].variants.map(([name, limit]) => [t(name), limit]));
    setCapacity(undefined);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>
            {t(task ? (supplies ? 'editList' : 'editShift') : supplies ? 'newList' : 'newShift')}
          </DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const read = (key: string) => String(form.get(key) ?? '').trim();
            const data: TaskDetails = {
              title: title.trim(),
              instructions: read('instructions'),
              capacity: places,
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
            const saved = await save(
              task ? { type: 'edit', id: task.id, task: data } : { type: 'add', tasks }
            );
            if (saved) onClose();
          }}
        >
          {supplies && !task && (
            <div className="grid grid-cols-3 gap-2 sm:col-span-2">
              {(Object.keys(PRESETS) as Preset[]).map((key) => {
                const Icon = PRESETS[key].icon;
                return (
                  <Button
                    key={key}
                    type="button"
                    size="sm"
                    variant={preset === key ? 'soft' : 'outline'}
                    aria-pressed={preset === key}
                    onClick={() => choosePreset(key)}
                  >
                    <Icon className="max-sm:hidden" /> {t(key)}
                  </Button>
                );
              })}
            </div>
          )}
          <label className={field}>
            {t(supplies ? 'listTitle' : 'name')}
            <Input
              required
              placeholder={t(supplies ? 'listExample' : 'shiftExample')}
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label className={field}>
            {t(supplies ? 'quantity' : minutes ? 'perShift' : 'capacity')}
            <Input
              type="number"
              required
              min={task?.taken || 1}
              max={999}
              value={places || ''}
              onChange={(e) => setCapacity(Number(e.target.value))}
            />
          </label>
          <label className={field}>
            {t(supplies ? 'deliveryFrom' : 'from')}
            <Input
              type="datetime-local"
              name="starts"
              required
              disabled={locked}
              defaultValue={toLocalValue(task?.starts ?? event.startDate)}
            />
          </label>
          <label className={field}>
            {t(supplies ? 'deliveryUntil' : 'until')}
            <Input
              type="datetime-local"
              name="ends"
              required
              disabled={locked}
              defaultValue={toLocalValue(task?.ends ?? event.endDate)}
            />
          </label>
          {locked && <p className="text-sm text-muted-foreground sm:col-span-2">{t('locked')}</p>}
          {supplies && (
            <fieldset disabled={locked} className="min-w-0 space-y-2 sm:col-span-2">
              {variants.map(([name, limit], i) => (
                <div key={i} className="flex items-end gap-2">
                  <label className={`${field} min-w-0 flex-1`}>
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
                  <label className={`${field} w-24`}>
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
                    variant="ghost"
                    size="icon"
                    aria-label={t('removeVariety', { name })}
                    onClick={() => setVariants(variants.filter((_, j) => i !== j))}
                  >
                    <Trash2 />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={variants.length >= 50}
                onClick={() => setVariants([...variants, ['', 5]])}
              >
                <Plus /> {t('more')}
              </Button>
              {variants.length > 0 && !task && (
                <p className="text-xs text-muted-foreground">{t('totalHint')}</p>
              )}
            </fieldset>
          )}
          {!supplies && !task && (
            <div className="sm:col-span-2">
              <Duration minutes={minutes} onChange={setMinutes} />
            </div>
          )}
          <label className={`${field} sm:col-span-2`}>
            {t(supplies ? 'listNote' : 'note')}
            <Input name="instructions" maxLength={500} defaultValue={task?.instructions} />
          </label>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={busy}>
              {t('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The start of an empty plan: a proposal from the bazaar's times or an earlier bazaar. */
export function Templates({ event, save, busy, hasRewards }: Props & { hasRewards: boolean }) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteers' });
  const events = useQuery(api.events.getMyEvents, { includePast: true });
  const id = useId();
  const [source, setSource] = useState('');
  const [excluded, setExcluded] = useState<number[]>([]);
  const [capacities, setCapacities] = useState<Record<number, number>>({});
  const sources =
    events?.filter((e) => e._id !== event._id && e.organizerId === event.organizerId) ?? [];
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
  const locale = sharedLocale();
  const date = formatBerlinDate(event.startDate, locale);
  const sameDay = base.every(
    (row) =>
      formatBerlinDate(row.starts, locale) === date && formatBerlinDate(row.ends, locale) === date
  );
  const tooMany = selected.some((batch) => !batch.length) || tasks.length > 250;
  const rules = plan?.rewards.flatMap((rule) => {
    const old = previous?.features?.feeGroups?.find((g) => g.id === rule.groupId);
    const match = event.features?.feeGroups?.find(
      (g) =>
        g.assignment !== 'selfDeclared' && g.label === old?.label && g.commission === old.commission
    );
    return match ? [{ ...rule, groupId: match.id }] : [];
  });
  const count = tasks.reduce((sum, row) => sum + row.capacity, 0);
  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5">
        <div>
          <h2 className="text-lg font-semibold">{t('proposal')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {previous ? t('proposalCopied', { event: previous.title }) : t('proposalText')}
          </p>
        </div>
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
          {sources.length > 0 && (
            <label className={`${field} sm:w-52`}>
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
      </div>
      {base.length > 0 && (
        <div className="flex items-center gap-3 border-y bg-muted/50 px-4 py-2.5 text-sm font-semibold sm:px-5">
          <Checkbox
            aria-label={t('selectAll')}
            checked={
              selected.length === base.length ? true : selected.length ? 'indeterminate' : false
            }
            onCheckedChange={() =>
              setExcluded(selected.length === base.length ? base.map((_, i) => i) : [])
            }
          />
          <span className="min-w-0 flex-1">{sameDay ? date : t('shifts')}</span>
          <span className="w-20 text-center">{t('spots')}</span>
        </div>
      )}
      <ul className="divide-y">
        {base.map((row, i) => {
          const checked = !excluded.includes(i);
          return (
            <li key={i} className="flex items-center gap-3 px-4 py-2 text-sm sm:px-5">
              <Checkbox
                id={`${id}-${i}`}
                checked={checked}
                onCheckedChange={(on) =>
                  setExcluded(on ? excluded.filter((n) => n !== i) : [...excluded, i])
                }
              />
              <label
                htmlFor={`${id}-${i}`}
                className="grid min-w-0 flex-1 cursor-pointer items-center sm:grid-cols-2 sm:gap-4"
              >
                <span
                  className={
                    checked ? 'break-words font-medium' : 'break-words text-muted-foreground'
                  }
                >
                  {row.title}
                </span>
                <span className="tabular-nums text-muted-foreground max-sm:text-xs">
                  {sameDay
                    ? taskTime(row, locale)
                    : formatBerlinRange(row.starts, row.ends, locale)}
                  {batches[i].length > 1 && ` · ${t('shiftCount', { count: batches[i].length })}`}
                </span>
              </label>
              <Input
                type="number"
                min={1}
                max={999}
                disabled={!checked}
                aria-label={`${row.title} · ${t(minutes && !row.supplies ? 'perShift' : 'spots')}`}
                className="w-20 text-center"
                value={(capacities[i] ?? row.capacity) || ''}
                onChange={(e) => setCapacities({ ...capacities, [i]: Number(e.target.value) })}
              />
            </li>
          );
        })}
      </ul>
      <div className="space-y-2 border-t p-4 text-sm sm:px-5">
        {previous && plan && !base.length && <p>{t('empty')}</p>}
        {hasRewards && previous && <p>{t('keepBonus')}</p>}
        {!hasRewards && !!rules?.length && <p>{t('bonusLevels', { count: rules.length })}</p>}
        {!hasRewards && rules?.length !== plan?.rewards.length && <p>{t('missing')}</p>}
        {invalid && <p role="alert">{t('invalidCapacity')}</p>}
        {tooMany && <p role="alert">{t('tooMany')}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span aria-live="polite" className="text-muted-foreground">
            {t('summary', { count: tasks.length, places: t('places', { count }) })}
          </span>
          <Button
            disabled={busy || !tasks.length || tooMany || invalid}
            className="max-sm:w-full"
            onClick={() => void save({ type: 'add', tasks, rules: hasRewards ? undefined : rules })}
          >
            {t('create')}
          </Button>
        </div>
      </div>
    </section>
  );
}

/** Cheaper fees for sellers who help: from how many shifts on which fee group applies. */
export function RewardsDialog({
  event,
  save,
  busy,
  rules,
  onClose,
}: Props & { rules: Reward[]; onClose: () => void }) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteers' });
  const groups = event.features?.feeGroups?.filter((g) => g.assignment !== 'selfDeclared') ?? [];
  const [rows, setRows] = useState(rules);
  const patch = (index: number, value: Partial<Reward>) =>
    setRows(rows.map((row, i) => (index === i ? { ...row, ...value } : row)));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('bonus')}</DialogTitle>
          <DialogDescription>{t('bonusHint')}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4 text-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await save({ type: 'rewards', rules: rows })) onClose();
          }}
        >
          {!groups.length && (
            <div className="space-y-3 rounded-xl border border-dashed p-5 text-center">
              <p>{t('groupHint')}</p>
              <Button asChild variant="outline" size="sm">
                <Link to={`/events/view/${event._id}/settings?tab=fees`}>{t('fees')}</Link>
              </Button>
            </div>
          )}
          {rows.map((row, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2 rounded-md border p-3">
              <label className={`${field} w-20`}>
                {t('threshold')}
                <Input
                  type="number"
                  required
                  min={1}
                  max={250}
                  value={row.minimum || ''}
                  onChange={(e) => patch(i, { minimum: Number(e.target.value) })}
                />
              </label>
              <label className={`${field} min-w-32 flex-1`}>
                {t('kind')}
                <NativeSelect
                  value={String(row.supplies)}
                  onChange={(e) => patch(i, { supplies: e.target.value === 'true' })}
                >
                  <option value="false">{t('shifts')}</option>
                  <option value="true">{t('lists')}</option>
                </NativeSelect>
              </label>
              <label className={`${field} min-w-40 flex-1`}>
                {t('group')}
                <NativeSelect
                  required
                  value={groups.some((g) => g.id === row.groupId) ? row.groupId : ''}
                  onChange={(e) => patch(i, { groupId: e.target.value })}
                >
                  <option value="">—</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label} · {g.commission} %
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t('removeRule')}
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          {groups.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={rows.length >= 16}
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
              <Plus /> {t('rule')}
            </Button>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel')}
            </Button>
            {(rules.length > 0 || rows.length > 0) && (
              <Button type="submit" disabled={busy}>
                {t('save')}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Duration({ minutes, onChange }: { minutes: number; onChange: (minutes: number) => void }) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteers' });
  return (
    <label className={`${field} sm:w-52`}>
      {t('minutes')}
      <NativeSelect value={minutes} onChange={(e) => onChange(Number(e.target.value))}>
        <option value={0}>{t('keep')}</option>
        {[30, 60, 90, 120, 180].map((n) => (
          <option key={n} value={n}>
            {t('minutesEach', { minutes: n })}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
}
