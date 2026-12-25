import { MailCheck, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api/functions';
import { useMutation, useQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import {
  MAX_RESERVED_ITEMS,
  RESERVATIONS_KEPT_DAYS,
  setBasket,
  toggleInBasket,
} from '../../lib/reservationBasket';
import { formatPrice } from '../../lib/utils';
import { dateLocale, sharedLocale } from '../../i18n/format';
import { discountedPrice } from '../../shared/eventFeatures';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { LabelWithInfo } from '../ui/info-tip';
import { Notice } from '../ui/notice';

export interface ReservableItem {
  _id: Id<'products'>;
  title: string;
  price: number;
  discountPercent?: number;
}

/** Name and address for the chosen items, then what happens next: the mail to confirm. */
export function ReservationDialog({
  eventId,
  items,
  gone,
  open,
  onOpenChange,
}: {
  eventId: Id<'events'>;
  items: ReservableItem[];
  /** Chosen, but sold or reserved by somebody else since */
  gone: ReservableItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('reservations');
  const viewer = useQuery(api.users.viewer);
  const create = useMutation(api.reservations.create);
  const [typed, setTyped] = useState<{ name?: string; email?: string }>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ email: string; confirmBy: number }>();
  const name = typed.name ?? viewer?.name ?? '';
  const email = typed.email ?? viewer?.email ?? '';
  const total = items.reduce(
    (sum, item) => sum + discountedPrice(item.price, item.discountPercent),
    0
  );
  const tooMany = items.length > MAX_RESERVED_ITEMS;

  const change = (next: boolean) => {
    if (busy) return;
    onOpenChange(next);
    if (!next) {
      setSent(undefined);
      setError(undefined);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const { confirmBy } = await create({
        eventId,
        productIds: items.map((item) => item._id),
        name: name.trim(),
        email: email.trim(),
        locale: sharedLocale(),
      });
      setSent({ email: email.trim(), confirmBy });
      setBasket(eventId, []);
    } catch (failure) {
      setError(getUserFacingErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        {sent ? (
          <>
            <DialogHeader>
              <MailCheck aria-hidden className="mx-auto h-10 w-10 text-primary sm:mx-0" />
              <DialogTitle>{t('sent.title')}</DialogTitle>
              <DialogDescription>
                {t('sent.text', {
                  email: sent.email,
                  time: new Date(sent.confirmBy).toLocaleTimeString(dateLocale(), {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                })}
              </DialogDescription>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">{t('sent.spam')}</p>
            <DialogFooter>
              <Button type="button" onClick={() => change(false)}>
                {t('sent.done')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="space-y-5">
            <DialogHeader>
              <DialogTitle>{t('dialog.title')}</DialogTitle>
              <DialogDescription>{t('dialog.text')}</DialogDescription>
            </DialogHeader>

            {items.length === 0 ? (
              <p className="text-sm">{t('dialog.empty')}</p>
            ) : (
              <div className="rounded-lg border">
                <ul aria-label={t('dialog.items')} className="divide-y">
                  {items.map((item) => (
                    <li key={item._id} className="flex items-center gap-2 py-1 pl-3 pr-1 text-sm">
                      <span className="min-w-0 flex-1 truncate">{item.title}</span>
                      <span className="shrink-0 tabular-nums">
                        {formatPrice(discountedPrice(item.price, item.discountPercent))} €
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t('dialog.remove', { title: item.title })}
                        onClick={() => toggleInBasket(eventId, item._id)}
                      >
                        <X aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ul>
                <p className="flex justify-between border-t py-2.5 pl-3 pr-12 text-sm font-semibold">
                  <span>{t('dialog.total')}</span>
                  <span className="tabular-nums">{formatPrice(total)} €</span>
                </p>
              </div>
            )}
            {gone.length > 0 && (
              <Notice variant="warning">
                {t('dialog.gone', { titles: gone.map((item) => item.title).join(', ') })}
              </Notice>
            )}
            {tooMany && (
              <Notice variant="warning">{t('dialog.tooMany', { max: MAX_RESERVED_ITEMS })}</Notice>
            )}

            <div className="space-y-4">
              <div className="space-y-2">
                <LabelWithInfo htmlFor="reservation-name" info={t('dialog.nameHint')}>
                  {t('dialog.name')}
                </LabelWithInfo>
                <Input
                  id="reservation-name"
                  autoComplete="name"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(event) => setTyped({ ...typed, name: event.target.value })}
                />
              </div>
              <div className="space-y-2">
                <LabelWithInfo htmlFor="reservation-email" info={t('dialog.emailHint')}>
                  {t('dialog.email')}
                </LabelWithInfo>
                <Input
                  id="reservation-email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(event) => setTyped({ ...typed, email: event.target.value })}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {t('dialog.privacy', { days: RESERVATIONS_KEPT_DAYS })}{' '}
              <Link to="/privacy" target="_blank" className="underline underline-offset-2">
                {t('dialog.privacyLink')}
              </Link>
            </p>
            {error && <Notice variant="destructive">{error}</Notice>}
            <DialogFooter>
              <Button type="submit" size="lg" disabled={busy || items.length === 0 || tooMany}>
                {t(busy ? 'dialog.sending' : 'dialog.submit')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
