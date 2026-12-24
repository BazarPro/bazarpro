import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import type { ProofSettings } from '../../../../../shared/eventFeatures';
import { getSiteUrl } from '../../../../../lib/seo';
import { QrCode } from '../../../../../components/ui/QrCode';
import { Button } from '../../../../../components/ui/button';
import { Checkbox } from '../../../../../components/ui/checkbox';
import { Input } from '../../../../../components/ui/input';

import { api } from '../../../../../lib/api/functions';
import { useMutation } from '../../../../../lib/api/react';
import type { Id, ProofSelection } from '../../../../../lib/api/types';
import type { QueuedProof } from '../../../../../lib/offlineCheckout';
import { dateLocale } from '../../../../../i18n/format';
import type { Choices, Line } from './proofSelection';

export function ProofPicker({
  selected,
  policy,
  lines,
  choices,
  onChange,
  offline,
  disabled,
}: {
  selected: ProofSelection[];
  policy: ProofSettings;
  lines: Line[];
  choices: Choices;
  onChange: (value: Choices) => void;
  offline: boolean;
  disabled: boolean;
}) {
  const { t } = useTranslation('organizer');

  return (
    <details open={selected.length > 0} className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-medium">
        {t('purchaseProof.title')} ({selected.length})
      </summary>
      <p className="my-2 text-sm text-muted-foreground">
        {t(offline ? 'purchaseProof.offline' : 'purchaseProof.delivery')}
      </p>
      <fieldset disabled={disabled} className="divide-y">
        {lines.map(({ productId: id, title }) => {
          const checked = selected.some((p) => p.productId === id);
          return (
            <div key={id} className="space-y-2 py-2">
              <label className="flex items-center gap-2">
                <Checkbox
                  checked={checked}
                  disabled={policy.mode === 'all'}
                  onCheckedChange={(on) =>
                    onChange({ ...choices, [id]: { ...choices[id], selected: on === true } })
                  }
                />
                {title}
              </label>
              {checked && (
                <Input
                  maxLength={100}
                  aria-label={t('purchaseProof.coding')}
                  placeholder={t('purchaseProof.coding')}
                  value={choices[id]?.coding ?? ''}
                  onChange={(e) =>
                    onChange({ ...choices, [id]: { selected: true, coding: e.target.value } })
                  }
                />
              )}
            </div>
          );
        })}
      </fieldset>
    </details>
  );
}

export function ProofAccess({ token }: { token: string }) {
  const { t } = useTranslation('organizer');
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!show) return;
    const timer = window.setTimeout(() => setShow(false), 60000);
    return () => window.clearTimeout(timer);
  }, [show]);
  const url = getSiteUrl() + '/proof#' + token;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" onClick={() => setShow(!show)}>
        {t(show ? 'purchaseProof.close' : 'purchaseProof.scan')}
      </Button>
      <a className="underline" target="_blank" rel="noreferrer" href={url}>
        {t('purchaseProof.title')}
      </a>
      {show && <QrCode value={url} className="size-48" />}
    </div>
  );
}

export function SyncedProofs({ eventId, sales }: { eventId: string; sales: QueuedProof[] }) {
  const { t } = useTranslation('organizer');
  const { t: tSales } = useTranslation('sales');
  const recover = useMutation(api.purchases.deskProofToken);
  const [access, setAccess] = useState<{ deskSaleId: string; token: string }>();
  const [busy, setBusy] = useState(false);
  async function load(deskSaleId: string) {
    setAccess(undefined);
    setBusy(true);
    try {
      const token = await recover({ eventId: eventId as Id<'events'>, deskSaleId });
      if (token) setAccess({ deskSaleId, token });
      else toast.error(tSales('proof.error'));
    } catch {
      toast.error(tSales('proof.loadFailed'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      className="rounded-xl border p-3"
      onToggle={(e) => {
        if (!e.currentTarget.open) setAccess(undefined);
      }}
    >
      <summary className="cursor-pointer">{t('purchaseProof.synced')}</summary>
      {sales.map(({ deskSaleId, soldAt, titles }) => (
        <div key={deskSaleId} className="space-y-2 py-2">
          <Button
            variant="outline"
            className="h-auto whitespace-normal"
            disabled={busy}
            onClick={() => void load(deskSaleId)}
          >
            {new Date(soldAt).toLocaleString(dateLocale())} · {titles.join(', ')}
          </Button>
          {access?.deskSaleId === deskSaleId && <ProofAccess token={access.token} />}
        </div>
      ))}
    </details>
  );
}
