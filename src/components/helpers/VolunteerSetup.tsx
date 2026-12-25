import { useId, useState } from 'react';
import { CakeSlice, CircleAlert, GlassWater, ListPlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { SaveVolunteerChange } from '../../hooks/useVolunteerChange';
import { sharedLocale } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import { localTime, toLocalValue } from '../../lib/eventDates';
import { formatBerlinDate, formatBerlinRange } from '../../shared/berlinTime';
import { HELPER_PERMISSIONS, type HelperPermission } from '../../shared/constants';
import {
  copyTasks,
  leavesPhase,
  phaseOf,
  phasesOf,
  splitTask,
  suggestedTasks,
  taskTime,
  type PhaseName,
  type PlanningEvent,
  type TaskDetails,
  type VolunteerTask,
} from '../../shared/volunteers';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { InfoTip } from '../ui/info-tip';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { NativeSelect } from '../ui/native-select';
import { Switch } from '../ui/switch';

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
  const { t: tPlan } = useTranslation('organizer', { keyPrefix: 'volunteerPlan' });
  const { t: tOrganizer } = useTranslation('organizer', { keyPrefix: 'sellers' });
  const [preset, setPreset] = useState<Preset>('custom');
  const [title, setTitle] = useState(task?.title ?? '');
  const [variants, setVariants] = useState<[string, number][]>(() =>
    Object.entries(task?.variants ?? {})
  );
  const [capacity, setCapacity] = useState<number | undefined>(task?.capacity);
  const [minutes, setMinutes] = useState(0);
  const [permissions, setPermissions] = useState<HelperPermission[]>(task?.permissions ?? []);
  const [sellers, setSellers] = useState(task?.sellers ?? true);
  const [external, setExternal] = useState(task?.external ?? false);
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
              permissions,
              sellers,
              external,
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
          {locked && (
            <p className="text-sm text-muted-foreground sm:col-span-2">{tPlan('locked')}</p>
          )}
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
                <p className="text-xs text-muted-foreground">{tPlan('totalHint')}</p>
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
          <fieldset className="min-w-0 space-y-3 rounded-lg bg-muted p-3 text-sm sm:col-span-2">
            <legend className="sr-only">{tPlan('whoSigns')}</legend>
            <p aria-hidden className="font-medium">
              {tPlan('whoSigns')}
            </p>
            <SwitchRow
              label={tPlan('whoSellers')}
              info={tPlan('whoSellersInfo')}
              checked={sellers}
              onChange={setSellers}
            />
            <SwitchRow
              label={tPlan('whoExternal')}
              info={tPlan('whoExternalInfo')}
              checked={external}
              onChange={setExternal}
            />
          </fieldset>
          {!supplies && (
            <fieldset className="min-w-0 space-y-2 rounded-lg bg-muted p-3 text-sm sm:col-span-2">
              <legend className="sr-only">{tPlan('shiftRights')}</legend>
              <p aria-hidden className="font-medium">
                {tPlan('shiftRights')}
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {HELPER_PERMISSIONS.map((right) => (
                  <label key={right} className="flex cursor-pointer items-center gap-2">
                    <Checkbox
                      checked={permissions.includes(right)}
                      onCheckedChange={(on) =>
                        setPermissions(
                          HELPER_PERMISSIONS.filter((p) =>
                            p === right ? !!on : permissions.includes(p)
                          )
                        )
                      }
                    />
                    <span className="min-w-0 break-words">{tOrganizer(`roleShort.${right}`)}</span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {tPlan(task?.taken ? 'shiftRightsChange' : 'shiftRightsHint')}
              </p>
            </fieldset>
          )}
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

function SwitchRow({
  label,
  info,
  checked,
  onChange,
}: {
  label: string;
  info: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1 leading-snug">
        <Label htmlFor={id} className="inline cursor-pointer font-normal leading-snug">
          {label}
        </Label>{' '}
        <InfoTip className="-my-1">{info}</InfoTip>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={(on) => onChange(!!on)} />
    </div>
  );
}

/** The start of an empty plan: a proposal from the bazaar's times or an earlier bazaar. */
export function Templates({ event, save, busy }: Props) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteers' });
  const { t: tPlan } = useTranslation('organizer', { keyPrefix: 'volunteerPlan' });
  const events = useQuery(api.events.getMyEvents, { includePast: true });
  const id = useId();
  const [source, setSource] = useState('');
  const [excluded, setExcluded] = useState<number[]>([]);
  const [capacities, setCapacities] = useState<Record<number, number>>({});
  const [times, setTimes] = useState<Record<number, { starts: number; ends: number }>>({});
  const [editing, setEditing] = useState<number | null>(null);
  const sources =
    events?.filter((e) => e._id !== event._id && e.organizerId === event.organizerId) ?? [];
  const previous = sources.find((e) => e._id === source);
  // The whole plan: without `roster` the tasks kept from the sellers would be missing
  const plan = useQuery(
    api.volunteers.plan,
    previous ? { eventId: previous._id, roster: true } : 'skip'
  );
  const [minutes, setMinutes] = useState(0);
  const base = previous
    ? plan
      ? copyTasks(plan, previous, event)
      : []
    : suggestedTasks(event, {
        setup: t('setup'),
        intake: t('intake'),
        checkout: t('checkout'),
        pickup: t('pickup'),
        cafe: t('cafe'),
        cleanup: t('cleanup'),
      }).map((task) => ({ ...task, phase: phaseOf(task, event) }));
  const rows = base.map(({ phase, ...original }, i) => {
    const task: TaskDetails = {
      ...original,
      ...times[i],
      capacity: capacities[i] ?? original.capacity,
    };
    const valid = task.ends > task.starts;
    return { task, valid, outside: valid && phase && leavesPhase(task, phase, event) && phase };
  });
  const batches = rows.map(({ task }) =>
    minutes && !task.supplies ? splitTask(task, minutes) : [task]
  );
  const wrongTime = rows.some(({ valid }, i) => !valid && !excluded.includes(i));
  const selected = batches.filter((_, i) => !excluded.includes(i));
  const tasks = selected.flat();
  const invalid = tasks.some(
    ({ capacity }) => !Number.isInteger(capacity) || capacity < 1 || capacity > 999
  );
  const locale = sharedLocale();
  const date = formatBerlinDate(event.startDate, locale);
  const phaseTimes = (name: PhaseName) =>
    phasesOf(event)
      .filter((phase) => phase.name === name)
      .map((phase) => taskTime(phase, locale))
      .join(', ');
  const sameDay = rows.every(
    ({ task: row }) =>
      formatBerlinDate(row.starts, locale) === date && formatBerlinDate(row.ends, locale) === date
  );
  const tooMany = (!wrongTime && selected.some((batch) => !batch.length)) || tasks.length > 250;
  const count = tasks.reduce((sum, row) => sum + row.capacity, 0);
  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5">
        <div>
          <h2 className="text-lg font-semibold">{t('proposal')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {previous
              ? `${tPlan('proposalCopied', { event: previous.title })} ${tPlan('times.aligned')}`
              : tPlan('proposalText')}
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
                  setTimes({});
                  setEditing(null);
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
        {rows.map(({ task: row, valid, outside }, i) => {
          const checked = !excluded.includes(i);
          const setTime = (change: { starts?: number; ends?: number }) =>
            setTimes({ ...times, [i]: { starts: row.starts, ends: row.ends, ...change } });
          return (
            <li key={i} className="px-4 py-2 text-sm sm:px-5">
              <div className="flex items-center gap-3">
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
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-9 shrink-0 text-muted-foreground"
                  disabled={!checked}
                  aria-expanded={editing === i}
                  aria-label={tPlan('times.edit', { task: row.title })}
                  title={tPlan('times.edit', { task: row.title })}
                  onClick={() => setEditing(editing === i ? null : i)}
                >
                  <Pencil className="size-4" />
                </Button>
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
              </div>
              {checked && editing === i && (
                <div className="grid gap-3 py-3 pl-7 sm:grid-cols-2">
                  {(['starts', 'ends'] as const).map((edge) => (
                    <label key={edge} className={field}>
                      {t(edge === 'starts' ? 'from' : 'until')}
                      <Input
                        type="datetime-local"
                        defaultValue={toLocalValue(row[edge])}
                        // Empty while it is typed: the time before stays
                        onChange={(e) =>
                          e.target.value && setTime({ [edge]: localTime(e.target.value) })
                        }
                      />
                    </label>
                  ))}
                </div>
              )}
              {checked && (!valid || outside) && (
                <p className="flex items-start gap-1.5 pb-1 pl-7 text-xs text-warning-soft-foreground">
                  <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                  {outside
                    ? tPlan(`times.outside.${outside}`, { time: phaseTimes(outside) })
                    : tPlan('times.invalid')}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <div className="space-y-2 border-t p-4 text-sm sm:px-5">
        {previous && plan && !base.length && <p>{t('empty')}</p>}
        {invalid && <p role="alert">{t('invalidCapacity')}</p>}
        {tooMany && <p role="alert">{tPlan('tooMany')}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span aria-live="polite" className="text-muted-foreground">
            {t('summary', { count: tasks.length, places: t('places', { count }) })}
          </span>
          <Button
            disabled={busy || !tasks.length || tooMany || invalid || wrongTime}
            className="max-sm:w-full"
            onClick={() => void save({ type: 'add', tasks })}
          >
            {t('create')}
          </Button>
        </div>
      </div>
    </section>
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
