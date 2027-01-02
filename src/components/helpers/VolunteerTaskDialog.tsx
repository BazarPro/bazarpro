import { useState } from 'react';
import {
  Check,
  Mail,
  Megaphone,
  MoreHorizontal,
  Pencil,
  Phone,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Undo2,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SaveVolunteerChange } from '../../hooks/useVolunteerChange';
import { sharedLocale } from '../../i18n/format';
import type { VendorWithCalculations } from '../../lib/api/types';
import { formatBerlinRange } from '../../shared/berlinTime';
import {
  entryState,
  freePlaces,
  takenOf,
  type PlanningEvent,
  type VolunteerEntry,
  type VolunteerTask,
} from '../../shared/volunteers';
import { SellerNumberBadge } from '../sellers/SellerNumberBadge';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { ConfirmDialog } from '../ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { NativeSelect } from '../ui/native-select';
import { SearchInput } from '../ui/search-input';
import { HelperRoleDialog, type HelperAction } from './HelperRoleDialog';
import { entryName, needsRelease } from './volunteerNames';

const MAX_SHOWN = 6;

/** One shift or supply list: who helps, confirming them, and adding somebody. */
export function VolunteerTaskDialog({
  event,
  task,
  entries,
  vendors,
  now,
  save,
  busy,
  onClose,
  onEdit,
  onMessage,
}: {
  event: PlanningEvent;
  task: VolunteerTask;
  entries: VolunteerEntry[];
  vendors: VendorWithCalculations[];
  now: number;
  save: SaveVolunteerChange;
  busy: boolean;
  onClose: () => void;
  onEdit: () => void;
  /** Writes to everybody in this task */
  onMessage: () => void;
}) {
  const { t } = useTranslation(['volunteers', 'organizer']);
  const [helperAction, setHelperAction] = useState<HelperAction | null>(null);
  const variants = Object.entries(task.variants);

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{task.title}</DialogTitle>
            <DialogDescription>
              {formatBerlinRange(task.starts, task.ends, sharedLocale())}
            </DialogDescription>
          </DialogHeader>
          {task.instructions && <p className="text-sm">{task.instructions}</p>}
          {task.permissions.length > 0 && (
            <p className="flex items-start gap-2 text-sm">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              {t('givesRights', {
                rights: task.permissions
                  .map((right) => t(`organizer:sellers.roleShort.${right}`))
                  .join(', '),
              })}
            </p>
          )}
          {variants.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {variants.map(([name, limit]) => (
                <li key={name}>
                  <Badge variant="secondary">
                    {name} · {takenOf(task, name)}/{limit}
                  </Badge>
                </li>
              ))}
            </ul>
          )}

          <section className="space-y-2">
            <h3 className="font-sans text-sm font-semibold">
              {t('helpers')} · {task.taken}/{task.taken + freePlaces(task)}
            </h3>
            {entries.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('nobody')}</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {entries.map((entry) => {
                  const vendor = vendors.find((v) => v._id === entry.userId);
                  const name = entryName(entry, vendors);
                  const mail = vendor?.email ?? vendor?.contactEmail ?? entry.guestEmail;
                  // Rights need an account; the owner has them all
                  const canHaveRights =
                    vendor && !vendor.managedByEventId && vendor._id !== event.organizerId;
                  const unreleased = needsRelease(entry, task, vendors, event.organizerId);
                  // During the shift both may be open; the rights are needed first
                  const releaseFirst = unreleased && task.ends > now;
                  const state = entryState(entry, task, now);
                  const settled = state === 'attended' || state === 'confirmed';
                  // Before it begins the team says yes, from then on: were they there?
                  const check = () =>
                    void save(
                      state === 'toCheck'
                        ? { type: 'attend', id: entry.id, attended: true }
                        : { type: 'confirm', id: entry.id, confirmed: true }
                    );
                  const checkLabel =
                    state === 'toConfirm' ? 'confirm' : task.supplies ? 'brought' : 'attended';
                  const release = (released: boolean) =>
                    void save({ type: 'release', id: entry.id, released });
                  return (
                    <li key={entry.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium">{name}</span>
                          <SellerNumberBadge number={vendor?.sellerNumber} />
                          {entry.guest && <Badge variant="outline">{t('noAccount')}</Badge>}
                          {entry.variant && <Badge variant="secondary">{entry.variant}</Badge>}
                        </div>
                        <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                          {vendor?.phone && (
                            <a
                              href={`tel:${vendor.phone}`}
                              className="inline-flex items-center gap-1 hover:underline"
                            >
                              <Phone className="size-3" /> {vendor.phone}
                            </a>
                          )}
                          {mail && (
                            <a
                              href={`mailto:${mail}`}
                              className="inline-flex items-center gap-1 hover:underline"
                            >
                              <Mail className="size-3 shrink-0" />
                              {/* Phones: the icon is enough, the address would wrap */}
                              <span className="max-sm:sr-only">{mail}</span>
                            </a>
                          )}
                        </div>
                      </div>
                      {settled ? (
                        <Badge variant="success">
                          <Check /> {t(state === 'confirmed' ? 'done' : checkLabel)}
                        </Badge>
                      ) : releaseFirst ? (
                        <Button
                          size="sm"
                          variant="soft"
                          disabled={busy}
                          title={t('volunteerPlan.releaseHint', { ns: 'organizer' })}
                          aria-label={t('releaseFor', { name })}
                          onClick={() => release(true)}
                        >
                          <ShieldCheck /> {t('release')}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          title={t(`${checkLabel}Hint`)}
                          aria-label={t(`${checkLabel}For`, { name })}
                          onClick={check}
                        >
                          <Check /> {t(checkLabel)}
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-8"
                            disabled={busy}
                            aria-label={t('organizer:sellers.moreFor', { name })}
                          >
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {releaseFirst && !settled && (
                            <DropdownMenuItem onSelect={check}>
                              <Check className="mr-2 size-4" /> {t(checkLabel)}
                            </DropdownMenuItem>
                          )}
                          {unreleased && (!releaseFirst || settled) && (
                            <DropdownMenuItem onSelect={() => release(true)}>
                              <ShieldCheck className="mr-2 size-4" /> {t('release')}
                            </DropdownMenuItem>
                          )}
                          {canHaveRights && entry.released && task.permissions.length > 0 && (
                            <DropdownMenuItem onSelect={() => release(false)}>
                              <ShieldOff className="mr-2 size-4" /> {t('unrelease')}
                            </DropdownMenuItem>
                          )}
                          {canHaveRights && (
                            <DropdownMenuItem
                              onSelect={() =>
                                setHelperAction({
                                  mode: vendor.ownPermissions ? 'edit' : 'add',
                                  vendor,
                                })
                              }
                            >
                              <ShieldCheck className="mr-2 size-4" />
                              {t(
                                vendor.ownPermissions
                                  ? 'organizer:sellers.editPermissions'
                                  : 'giveRights'
                              )}
                            </DropdownMenuItem>
                          )}
                          {settled && (
                            <DropdownMenuItem
                              onSelect={() =>
                                void save(
                                  state === 'attended'
                                    ? { type: 'attend', id: entry.id, attended: false }
                                    : { type: 'confirm', id: entry.id, confirmed: false }
                                )
                              }
                            >
                              <Undo2 className="mr-2 size-4" />{' '}
                              {t(state === 'attended' ? 'undoAttended' : 'undo')}
                            </DropdownMenuItem>
                          )}
                          {state !== 'attended' && (
                            <DropdownMenuItem
                              onSelect={() => void save({ type: 'leave', id: entry.id })}
                            >
                              <UserMinus className="mr-2 size-4" /> {t('leave')}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </li>
                  );
                })}
              </ul>
            )}
            {entries.some((entry) => entry.userId || entry.guestEmail) && task.starts > now && (
              <p className="text-xs text-muted-foreground">
                {t('volunteerPlan.reminderHint', { ns: 'organizer' })}
              </p>
            )}
          </section>

          {freePlaces(task) > 0 && (
            <AddHelper task={task} entries={entries} vendors={vendors} save={save} busy={busy} />
          )}

          <DialogFooter>
            {entries.length === 0 && (
              <ConfirmDialog
                trigger={
                  <Button variant="danger" className="sm:mr-auto" disabled={busy}>
                    <Trash2 /> {t('delete')}
                  </Button>
                }
                title={t('deleteTitle', { title: task.title })}
                description={formatBerlinRange(task.starts, task.ends, sharedLocale())}
                confirmLabel={t('delete')}
                destructive
                onConfirm={() =>
                  void save({ type: 'delete', id: task.id }).then((done) => done && onClose())
                }
              />
            )}
            {entries.length > 0 && (
              <Button variant="outline" onClick={onMessage}>
                <Megaphone /> {t('volunteerPlan.messageTask', { ns: 'organizer' })}
              </Button>
            )}
            <Button variant="outline" onClick={onEdit}>
              <Pencil /> {t('edit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <HelperRoleDialog
        eventId={event._id}
        action={helperAction}
        onActionChange={setHelperAction}
      />
    </>
  );
}

/** One field for everybody: a seller from the list, or a name for someone without an account */
function AddHelper({
  task,
  entries,
  vendors,
  save,
  busy,
}: {
  task: VolunteerTask;
  entries: VolunteerEntry[];
  vendors: VendorWithCalculations[];
  save: SaveVolunteerChange;
  busy: boolean;
}) {
  const { t } = useTranslation('volunteers');
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState('');
  const open = Object.keys(task.variants).filter((v) => takenOf(task, v) < task.variants[v]);
  // The variety just filled gives way to the next one
  const variant = open.includes(chosen) ? chosen : open[0];
  const name = search.trim();
  const lower = name.toLowerCase();
  const matches = name
    ? vendors.filter(
        (v) =>
          !v.excluded &&
          !entries.some((entry) => entry.userId === v._id) &&
          (v.name?.toLowerCase().includes(lower) ||
            v.email?.toLowerCase().includes(lower) ||
            String(v.sellerNumber ?? '') === lower)
      )
    : [];
  const add = async (who: { seller: string } | { guest: string }) => {
    if (await save({ type: 'join', id: task.id, variant, ...who })) setSearch('');
  };
  const row =
    'flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent disabled:opacity-50';

  return (
    <section className="space-y-2">
      <h3 className="font-sans text-sm font-semibold">{t('assign')}</h3>
      <div className="flex flex-col gap-2 sm:flex-row">
        {variant && (
          <NativeSelect
            className="sm:w-44"
            aria-label={t('variety')}
            value={variant}
            onChange={(e) => setChosen(e.target.value)}
          >
            {open.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </NativeSelect>
        )}
        <SearchInput
          className="flex-1"
          maxLength={100}
          placeholder={t('search')}
          aria-label={t('search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {name && (
        <ul className="divide-y rounded-md border">
          {matches.slice(0, MAX_SHOWN).map((v) => (
            <li key={v._id}>
              <button
                type="button"
                className={row}
                disabled={busy}
                onClick={() => void add({ seller: v._id })}
              >
                <UserPlus className="size-4 shrink-0 text-primary" />
                <span className="flex min-w-0 items-center gap-1.5 font-medium">
                  <span className="truncate">{v.name ?? v.email}</span>
                  <SellerNumberBadge number={v.sellerNumber} />
                </span>
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              className={row}
              disabled={busy}
              onClick={() => void add({ guest: name })}
            >
              <UserPlus className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 break-words">{t('assignGuest', { name })}</span>
            </button>
          </li>
        </ul>
      )}
    </section>
  );
}
