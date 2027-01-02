import { Checkbox } from '../components/ui/checkbox';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { Input } from '../components/ui/input';
import { ApiError } from '../lib/api/apiError';
import { api } from '../lib/api/functions';
import type { PurchaseProof } from '../lib/api/types';
import { useMutation } from '../lib/api/react';
import { formatPrice } from '../lib/utils';
import { categoryFieldText } from '../i18n/categoryFields';
import { dateLocale } from '../i18n/format';
import i18n from '../i18n';
import { savePdf } from '../lib/saveFile';

function facts(p: PurchaseProof) {
  const t = i18n.getFixedT(null, 'sales');
  return [
    [t('proof.seller'), [p.seller, p.address].filter(Boolean).join(', ')],
    ...p.attributes.map((a) => [categoryFieldText(a, 'label') ?? a.label, a.value]),
    ...(p.coding ? [[t('proof.code'), p.coding]] : []),
    [t('proof.paid'), formatPrice(p.price) + ' €'],
  ];
}

async function download(p: PurchaseProof, contract = false) {
  const t = i18n.getFixedT(null, 'sales');
  try {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF();
    let y = 22;
    function write(text: string, size = 11, bold = false) {
      doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size);
      for (const line of doc.splitTextToSize(text, 170)) {
        if (y > 274) {
          doc.addPage();
          y = 22;
        }
        doc.text(line, 20, y);
        y += size * 0.5 + 2;
      }
    }
    write(t(contract ? 'proof.contract' : 'proof.title'), 20, true);
    write(p.event, 13);
    write(new Date(p.soldAt).toLocaleString(dateLocale()) + '  ·  ' + p.id, 9);
    y += 8;
    write(p.title, 15, true);
    for (const [label, value] of facts(p)) {
      write(label, 10, true);
      write(value);
      y += 2;
    }
    if (p.buyer || contract) {
      write(t('proof.buyer'), 10, true);
      write(
        [p.buyer?.name, p.buyer?.email, p.buyer?.address].filter(Boolean).join(', ') ||
          '__________________________________________'
      );
    }
    if (contract) {
      y += 6;
      write(t('proof.agreement'));
    }
    if (y > 230) {
      doc.addPage();
      y = 20;
    }
    for (const party of [t('proof.seller'), ...(contract ? [t('proof.buyer')] : [])]) {
      y += 17;
      doc.line(20, y, 140, y);
      y += 5;
      write(party + ' · ' + t('proof.sign'), 9);
    }
    await savePdf(doc, (contract ? 'Kaufvertrag-' : 'Kaufnachweis-') + p.id + '.pdf');
  } catch {
    toast.error(t('proof.error'));
  }
}

export function SellerProofButton({ purchaseId }: { purchaseId: string }) {
  const { t } = useTranslation('sales');
  const open = useMutation(api.purchases.openProofs);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          const [proof] = await open({ purchaseId });
          if (proof) return await download(proof);
        } catch {
          /* expired or offline */
        }
        toast.error(t('proof.error'));
      }}
    >
      {t('proof.title')}
    </Button>
  );
}

function BuyerProof({ proof, token }: { proof: PurchaseProof; token: string }) {
  const { t } = useTranslation('sales');
  const share = useMutation(api.purchases.shareContact);
  const [buyer, setBuyer] = useState({ name: '', email: '', address: '' });
  const [consent, setConsent] = useState(false);
  const [shared, setShared] = useState(proof.shared);
  const [withdrawn, setWithdrawn] = useState(proof.withdrawn);
  const [busy, setBusy] = useState(false);
  const copy = Object.values(buyer).some((v) => v.trim()) ? { ...proof, buyer } : proof;
  async function updateConsent(grant: boolean) {
    setBusy(true);
    try {
      const id = { token, purchaseId: proof.id };
      const ok = await share(
        grant ? { ...id, consent: true, ...buyer } : { ...id, consent: false }
      );
      if (!ok) {
        toast.error(t('proof.error'));
        return;
      }
      if (!grant) setWithdrawn(true);
      setConsent(false);
      setShared(grant);
    } catch {
      toast.error(t('proof.error'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="space-y-4 rounded-xl border bg-card p-5">
      <header>
        <h2 className="text-xl font-semibold">{proof.title}</h2>
        <p className="text-sm text-muted-foreground">
          {proof.event} · {new Date(proof.soldAt).toLocaleString(dateLocale())}
        </p>
      </header>
      {proof.organizerContact && (
        <p className="text-sm break-words">
          {t('proof.organizer')} · {proof.organizerContact}
        </p>
      )}
      <dl className="divide-y">
        {facts(proof).map(([k, v], i) => (
          <div key={i} className="flex flex-wrap justify-between gap-2 py-2">
            <dt>{k}</dt>
            <dd className="font-medium wrap-anywhere">{v}</dd>
          </div>
        ))}
      </dl>
      <form
        autoComplete="off"
        noValidate={shared}
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && !shared && !withdrawn && consent) void updateConsent(true);
        }}
      >
        <h3 className="font-medium">{t('proof.details')}</h3>
        <p className="text-sm text-muted-foreground">{t('proof.local')}</p>
        {(['name', 'email', 'address'] as const).map((key) => (
          <label key={key} className="block text-sm">
            {t(`proof.${key}`)}
            <Input
              type={key === 'email' ? 'email' : 'text'}
              maxLength={{ name: 120, email: 254, address: 200 }[key]}
              required={!shared && consent && key !== 'address'}
              value={buyer[key]}
              onChange={(e) => {
                setBuyer({ ...buyer, [key]: e.target.value });
                setConsent(false);
              }}
            />
          </label>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => void download(copy)}>
            {t('proof.download')}
          </Button>
          <Button variant="outline" type="button" onClick={() => void download(copy, true)}>
            {t('proof.form')}
          </Button>
        </div>
        {proof.contact && (
          <div className="space-y-3 border-t pt-4 text-sm">
            {withdrawn ? (
              <p>{t('proof.withdrawn')}</p>
            ) : (
              <>
                {shared ? (
                  <p>{t('proof.sent')}</p>
                ) : (
                  <label className="flex items-start gap-2">
                    <Checkbox
                      className="mt-0.5"
                      checked={consent}
                      onCheckedChange={(on) => setConsent(on === true)}
                    />
                    {t('proof.consent', { seller: proof.seller })}
                  </label>
                )}
                <p className="text-muted-foreground">{t('proof.privacy')}</p>
                {shared ? (
                  <ConfirmDialog
                    trigger={
                      <Button type="button" disabled={busy}>
                        {t('proof.withdraw')}
                      </Button>
                    }
                    title={t('proof.withdraw')}
                    description={t('proof.confirmWithdraw')}
                    confirmLabel={t('proof.withdraw')}
                    destructive
                    onConfirm={() => void updateConsent(false)}
                  />
                ) : (
                  <Button type="submit" variant="outline" disabled={busy || !consent}>
                    {t('proof.send')}
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </form>
    </article>
  );
}

export function PurchaseProofPage() {
  const { t } = useTranslation('sales');
  const { t: tCommon } = useTranslation('common');
  const token = useLocation().hash.slice(1);
  const open = useMutation(api.purchases.openProofs);
  const [result, setResult] = useState<{ token: string; list: PurchaseProof[] | null }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    open({ token })
      .then((list) => {
        if (active) setResult({ token, list });
      })
      .catch((error: unknown) => {
        if (active)
          setResult({ token, list: error instanceof ApiError && error.status === 400 ? [] : null });
      });
    return () => {
      active = false;
    };
  }, [token, open, attempt]);
  return (
    <main className="mx-auto max-w-xl space-y-4 p-4">
      <h1 className="text-2xl font-semibold">{t('proof.title')}</h1>
      {result?.token !== token ? (
        <p>{t('proof.loading')}</p>
      ) : result.list === null ? (
        <div role="alert" className="space-y-3">
          <p>{t('proof.loadFailed')}</p>
          <Button
            onClick={() => {
              setResult(undefined);
              setAttempt((n) => n + 1);
            }}
          >
            {tCommon('loadState.retry')}
          </Button>
        </div>
      ) : !result.list.length ? (
        <p>{t('proof.error')}</p>
      ) : (
        <>
          <p>{t('proof.intro')}</p>
          {result.list.map((proof) => (
            <BuyerProof key={proof.id} token={token} proof={proof} />
          ))}
        </>
      )}
    </main>
  );
}
