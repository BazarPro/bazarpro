import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Copy, Share2, TicketCheck } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { ConfirmDialog } from '../../../components/ui/confirm-dialog';
import { FormSection } from '../../../components/ui/form-section';
import { ListSkeleton } from '../../../components/ui/loading';
import { Notice } from '../../../components/ui/notice';
import { QrCode } from '../../../components/ui/QrCode';
import { api } from '../../../lib/api/functions';
import { useMutation, useQuery } from '../../../lib/api/react';
import type { Id } from '../../../lib/api/types';
import { getUserFacingErrorMessage } from '../../../lib/errors';
import { pickupPassUrl } from '../../../lib/pickupPass';
import { formatDateTimeDE } from '../../../lib/utils';

/** The seller's pass for somebody else to pick up their unsold items (#420). */
export function PickupPassSection({
  eventId,
  eventTitle,
}: {
  eventId: Id<'events'>;
  eventTitle: string;
}) {
  const { t } = useTranslation('leftovers');
  const mine = useQuery(api.pickupPasses.getMine, { eventId });
  const create = useMutation(api.pickupPasses.create);
  const revoke = useMutation(api.pickupPasses.revoke);
  // The backend keeps only a hash: the link is here until the page closes
  const [token, setToken] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState<'renew' | 'revoke' | null>(null);

  const run = async (action: () => Promise<void>) => {
    setSaving(true);
    try {
      await action();
      setAsking(null);
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };
  const makePass = () => run(async () => setToken((await create({ eventId })).token));
  const takeBack = () =>
    run(async () => {
      await revoke({ eventId });
      setToken(null);
      toast.success(t('pass.revoked'));
    });

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t('linkCopied', { ns: 'common' }));
    } catch {
      toast.error(url);
    }
  };
  const share = async (url: string) => {
    if (!navigator.share) return copy(url);
    try {
      await navigator.share({
        title: t('pass.shareTitle', { event: eventTitle }),
        text: t('pass.shareText', { event: eventTitle }),
        url,
      });
    } catch {
      // Closed the share sheet
    }
  };

  const content = () => {
    if (!mine) return <ListSkeleton rows={1} />;
    const { pass, openCount, possible } = mine;

    if (pass?.state === 'valid') {
      const url = token && pickupPassUrl(token);
      return (
        <div className="space-y-4">
          {url ? (
            <div className="flex flex-col items-center gap-4 rounded-lg border p-4 sm:flex-row sm:items-start">
              <QrCode value={url} className="w-40 shrink-0 rounded-lg border bg-white p-1" />
              <div className="w-full min-w-0 space-y-3">
                <div className="space-y-1">
                  <p className="font-medium">{t('pass.linkTitle')}</p>
                  <p className="text-sm text-muted-foreground">{t('pass.linkText')}</p>
                </div>
                <p className="break-all rounded-md bg-muted px-3 py-2 text-xs">{url}</p>
                <div className="flex flex-wrap gap-2">
                  <Button className="gap-2" onClick={() => void share(url)}>
                    <Share2 className="size-4" /> {t('pass.share')}
                  </Button>
                  <Button variant="outline" className="gap-2" onClick={() => void copy(url)}>
                    <Copy className="size-4" /> {t('pass.copy')}
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <Notice icon={TicketCheck} title={t('pass.active')}>
              {t('pass.validUntil', { time: formatDateTimeDE(pass.validUntil) })}
            </Notice>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {url ? (
              <p className="mr-auto text-sm text-muted-foreground">
                {t('pass.validUntil', { time: formatDateTimeDE(pass.validUntil) })}
              </p>
            ) : (
              <Button
                variant="outline"
                disabled={!possible || openCount === 0}
                onClick={() => setAsking('renew')}
              >
                {t('pass.renew')}
              </Button>
            )}
            <Button
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={() => setAsking('revoke')}
            >
              {t('pass.revoke')}
            </Button>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        {pass?.state === 'used' && pass.usedAt !== undefined && (
          <Notice
            variant="success"
            title={t('pass.usedTitle', { time: formatDateTimeDE(pass.usedAt) })}
          >
            {t('pass.used', { count: pass.returnedCount ?? 0 })}
          </Notice>
        )}
        {pass?.state === 'expired' && <Notice>{t('pass.expired')}</Notice>}
        {possible && openCount > 0 ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button loading={saving} disabled={saving} onClick={() => void makePass()}>
              {t('pass.create')}
            </Button>
            <p className="text-sm text-muted-foreground">{t('pass.open', { count: openCount })}</p>
          </div>
        ) : (
          pass?.state !== 'used' && (
            <p className="text-sm text-muted-foreground">
              {t(possible ? 'pass.notYet' : 'pass.over')}
            </p>
          )
        )}
      </div>
    );
  };

  return (
    <FormSection
      icon={TicketCheck}
      title={t('pass.title')}
      description={t('pass.text')}
      info={t('pass.info')}
    >
      {content()}
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => !open && !saving && setAsking(null)}
        title={t(asking === 'revoke' ? 'pass.revokeTitle' : 'pass.renewTitle')}
        description={t(asking === 'revoke' ? 'pass.revokeText' : 'pass.renewText')}
        confirmLabel={t(asking === 'revoke' ? 'pass.revoke' : 'pass.renew')}
        destructive={asking === 'revoke'}
        loading={saving}
        onConfirm={(e) => {
          e.preventDefault();
          void (asking === 'revoke' ? takeBack() : makePass());
        }}
      />
    </FormSection>
  );
}
