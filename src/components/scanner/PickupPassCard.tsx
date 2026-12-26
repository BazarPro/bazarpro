import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Gift, Image as ImageIcon, SearchX, TicketCheck, UserCircle } from 'lucide-react';
import { useNowPassing } from '../../hooks/useNowPassing';
import { api } from '../../lib/api/functions';
import { useMutation, useQueryResult } from '../../lib/api/react';
import type { FunctionReturnType, Id } from '../../lib/api/types';
import { useDisconnected } from '../../lib/offlineMode';
import { formatDateTimeDE } from '../../lib/utils';
import { Button } from '../ui/button';
import { Notice } from '../ui/notice';
import { Skeleton } from '../ui/skeleton';
import { StorageImage } from '../ui/StorageImage';
import { useChange } from '../../hooks/useChange';

type CheckedPass = NonNullable<FunctionReturnType<typeof api.pickupPasses.check>>;

/**
 * A scanned pickup pass (#420): whose items they are and which ones to give back. Looking at
 * it uses nothing up, only confirming the handover does. That needs the backend, so without
 * a connection nothing can be confirmed.
 */
export function PickupPassCard({
  eventId,
  token,
  eventEnd,
  canReturn,
  onOpenSeller,
}: {
  eventId: Id<'events'>;
  token: string;
  eventEnd: number | undefined;
  canReturn: boolean;
  onOpenSeller: (sellerId: Id<'users'>) => void;
}) {
  const { t } = useTranslation('leftovers');
  const disconnected = useDisconnected();
  const { value: pass, failed } = useQueryResult(api.pickupPasses.check, { eventId, token });
  const handOver = useMutation(api.pickupPasses.handOver);
  const { run, busy: saving } = useChange();
  const [handedOver, setHandedOver] = useState<number | null>(null);
  const now = useNowPassing([eventEnd]);

  const confirm = async (items: CheckedPass['items']) => {
    await run(async () => {
      const { returnedCount } = await handOver({
        eventId,
        token,
        productIds: items.map((item) => item.productId),
      });
      setHandedOver(returnedCount);
    });
  };

  const problem = (current: CheckedPass): string | null => {
    switch (current.state) {
      case 'used':
        return current.usedAt === undefined
          ? t('scan.used')
          : t('scan.usedAt', { time: formatDateTimeDE(current.usedAt) });
      case 'revoked':
        return t('scan.revoked');
      case 'expired':
        return t('scan.expired', { time: formatDateTimeDE(current.validUntil) });
      default:
        return null;
    }
  };

  const content = () => {
    // Also what was checked a moment ago may be used up by now
    if (disconnected) return <Notice variant="warning">{t('scan.offline')}</Notice>;
    // Not "unknown": the pass may well be good
    if (failed) return <Notice variant="warning">{t('scan.checkFailed')}</Notice>;
    if (pass === null) return <Notice variant="destructive">{t('scan.unknown')}</Notice>;
    if (pass === undefined) return <Skeleton className="h-24 w-full" />;
    if (handedOver !== null) {
      return (
        <p
          role="status"
          className="flex min-h-12 items-center gap-2 rounded-lg bg-success-soft px-3 py-2 text-sm font-medium text-success-soft-foreground"
        >
          <Check className="size-5 shrink-0" />
          {t('scan.done', { count: handedOver })}
        </p>
      );
    }
    const refused = problem(pass);
    if (refused) return <Notice variant="destructive" title={refused} />;
    // Their settlement is final: whoever pays out takes it back first
    if (pass.paidOut) {
      return (
        <Notice variant="destructive" title={t('scan.paidOut')}>
          {t('scan.paidOutText')}
        </Notice>
      );
    }
    return (
      <>
        {pass.items.length === 0 ? (
          <p className="text-sm">{t('scan.nothing')}</p>
        ) : (
          <>
            <p className="text-sm font-medium">
              {t('scan.toReturn', { count: pass.items.length })}
            </p>
            <ul className="divide-y rounded-lg border">
              {pass.items.map((item) => (
                <li key={item.productId} className="flex items-center gap-3 p-2">
                  <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
                    {item.image ? (
                      <StorageImage
                        storageId={item.image}
                        sizes="40px"
                        alt=""
                        className="size-full object-cover"
                      />
                    ) : (
                      <ImageIcon className="size-4 text-muted-foreground/40" />
                    )}
                  </span>
                  <span className="min-w-0 text-sm">
                    <span className="line-clamp-2 break-words font-medium">{item.title}</span>
                    {item.locationLabel && (
                      <span className="block text-muted-foreground">
                        {t('scan.place', { place: item.locationLabel })}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        {pass.missingTitles.length > 0 && (
          <div className="flex items-start gap-2 text-sm text-warning-soft-foreground">
            <SearchX className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p className="min-w-0 break-words">
              {t('scan.missing', { titles: pass.missingTitles.join(', ') })}
            </p>
          </div>
        )}
        {pass.donationCount > 0 && (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Gift className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('scan.donations', { count: pass.donationCount })}
          </p>
        )}
        {pass.items.length > 0 &&
          (canReturn ? (
            <>
              {eventEnd !== undefined && eventEnd > now && (
                <Notice variant="warning">{t('scan.early')}</Notice>
              )}
              <Button
                size="lg"
                className="h-12 w-full"
                loading={saving}
                disabled={saving}
                onClick={() => void confirm(pass.items)}
              >
                {!saving && <Check className="size-5" />} {t('scan.handOver')}
              </Button>
            </>
          ) : (
            <Notice variant="warning">{t('scan.noRight')}</Notice>
          ))}
      </>
    );
  };

  return (
    <section
      aria-label={t('scan.title')}
      className="max-h-[65dvh] space-y-3 overflow-y-auto rounded-2xl border bg-card p-3 text-card-foreground shadow-lg"
      data-testid="scanned-pass"
    >
      <div className="flex items-center gap-3">
        <TicketCheck className="size-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {pass?.sellerNumber !== undefined
              ? t('scan.titleSeller', { number: pass.sellerNumber })
              : t('scan.title')}
          </p>
          {/* To compare with the ID of whoever stands there; the bazaar is the one open here */}
          {pass?.sellerName && <p className="break-words font-medium">{pass.sellerName}</p>}
          {pass && <p className="truncate text-sm text-muted-foreground">{pass.eventTitle}</p>}
        </div>
        {pass && (
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label={t('scan.openSeller')}
            title={t('scan.openSeller')}
            onClick={() => onOpenSeller(pass.sellerId)}
          >
            <UserCircle className="size-5" />
          </Button>
        )}
      </div>
      {content()}
    </section>
  );
}
