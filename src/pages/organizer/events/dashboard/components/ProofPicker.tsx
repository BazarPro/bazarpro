import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProofSettings } from '../../../../../shared/eventFeatures';
import { getSiteUrl } from '../../../../../lib/seo';
import { QrCode } from '../../../../../components/ui/QrCode';
import { Button } from '../../../../../components/ui/button';
import { Input } from '../../../../../components/ui/input';

import { selectProofs, type Choices, type Line } from './proofSelection';

export function ProofPicker({
  policy,
  lines,
  choices,
  onChange,
  offline,
  disabled,
}: {
  policy: ProofSettings;
  lines: Line[];
  choices: Choices;
  onChange: (value: Choices) => void;
  offline: boolean;
  disabled: boolean;
}) {
  const { t } = useTranslation('organizer');
  const selected = selectProofs(policy, lines, choices);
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
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={policy.mode === 'all'}
                  onChange={(e) => onChange({ ...choices, [id]: { selected: e.target.checked } })}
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
