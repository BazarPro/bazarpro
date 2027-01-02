import { ArrowLeftRight, ChevronDown, LogOut, Store } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useChange } from '../../hooks/useChange';
import type { Id } from '../../lib/api/types';
import { useCashRegister } from '../../lib/cashRegister';
import { formatBerlinTime } from '../../shared/berlinTime';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

/**
 * At which register the desk sells, where a bazaar has several (nothing at all otherwise): to
 * choose at the start, to hand over when the shift changes. Selling goes on meanwhile.
 */
export function RegisterBar({ eventId }: { eventId: Id<'events'> }) {
  const { t } = useTranslation('organizer');
  const { registers, several, current, takenOver, take, leave } = useCashRegister(eventId);
  const { run, busy } = useChange();
  if (!several) return null;
  const holderOf = ({ holder, mine, since }: (typeof registers)[number]) =>
    !holder
      ? t('registers.free')
      : mine
        ? t('registers.you')
        : since
          ? t('registers.heldSince', { name: holder, time: formatBerlinTime(since) })
          : holder;

  if (!current || takenOver) {
    return (
      <section
        aria-label={t('registers.which')}
        className="rounded-2xl border-2 border-primary/40 bg-primary/5 p-4 dark:bg-primary/10"
        data-testid="register-choice"
      >
        <h2 className="font-extrabold">
          {takenOver
            ? t('registers.takenOver', { name: takenOver, register: current?.name })
            : t('registers.which')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('registers.whichText')}</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {registers.map((register) => (
            <Button
              key={register._id}
              variant="outline"
              disabled={busy}
              className="h-auto min-h-14 justify-start whitespace-normal rounded-xl px-4 text-left"
              onClick={() =>
                void run(
                  () => take(register._id),
                  t('registers.taken', { register: register.name })
                )
              }
            >
              <Store className="size-5 text-primary dark:text-foreground" />
              <span className="min-w-0">
                <span className="block font-semibold wrap-anywhere">{register.name}</span>
                <span className="block text-xs font-normal text-muted-foreground">
                  {holderOf(register)}
                </span>
              </span>
            </Button>
          ))}
        </div>
      </section>
    );
  }

  return (
    <div className="flex items-center gap-2 text-sm" data-testid="register-bar">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" disabled={busy} className="min-w-0 shrink">
            <Store />
            <span className="truncate font-semibold">{current.name}</span>
            <ChevronDown className="opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-w-xs">
          <DropdownMenuItem
            onSelect={() =>
              void run(() => leave(current._id), t('registers.left', { register: current.name }))
            }
          >
            <LogOut /> {t('registers.leave')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {registers
            .filter((register) => register._id !== current._id)
            .map((register) => (
              <DropdownMenuItem
                key={register._id}
                onSelect={() =>
                  void run(
                    async () => {
                      if (current.mine) await leave(current._id);
                      await take(register._id);
                    },
                    t('registers.taken', { register: register.name })
                  )
                }
              >
                <ArrowLeftRight />
                <span className="flex min-w-0 flex-col">
                  {t('registers.change', { register: register.name })}
                  <span className="text-xs text-muted-foreground">{holderOf(register)}</span>
                </span>
              </DropdownMenuItem>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
