import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/ui/button';
import { api } from '../../lib/api/functions';
import { useConnected, useMutation } from '../../lib/api/react';

export function SystemCheck({ mode, configured }: { mode: string; configured: boolean }) {
  const { t } = useTranslation('admin');
  const connected = useConnected();
  const check = useMutation(api.instance.checkSystem);
  const send = useMutation(api.instance.testMail);
  const [report, setReport] = useState<Awaited<ReturnType<typeof check>>>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [step, setStep] = useState(0);
  async function run(mail: boolean) {
    setBusy(true);
    setMessage('');
    try {
      if (mail) setMessage((await send({})) ? t('system.sent') : t('system.failed'));
      else setReport(await check({}));
    } catch {
      setMessage(t('system.failed'));
      setReport(undefined);
    } finally {
      setBusy(false);
    }
  }
  const data = report && { ...report, https: location.protocol === 'https:', websocket: connected };
  const version = import.meta.env.VITE_APP_VERSION || 'dev';
  const steps = [t('system.first'), t('system.second'), t('system.third')];
  return (
    <details
      open={!configured && mode === 'single'}
      className="max-w-4xl rounded-xl border bg-card p-5"
    >
      <summary className="cursor-pointer font-semibold">{t('system.title')}</summary>
      <div className="mt-4 space-y-4">
        {!configured && mode === 'single' && (
          <div className="rounded-lg bg-muted p-4">
            <p aria-live="polite">
              {step + 1}/3 · {steps[step]}
            </p>
            <Button
              className="mt-3"
              type="button"
              variant="outline"
              onClick={() => {
                if (step === 2) document.getElementById('instance-name')?.focus();
                else setStep(step + 1);
              }}
            >
              {step === 2 ? t('settings.name') : t('system.next')}
            </Button>
          </div>
        )}
        <p className="text-sm">
          {version} · {mode}
        </p>
        {data && (
          <dl className="grid grid-cols-2 gap-2 text-sm">
            {(['database', 'storage', 'https', 'websocket', 'smtp', 'sumup', 'oidc'] as const).map(
              (key) => {
                const optional = key === 'smtp' || key === 'sumup' || key === 'oidc';
                return (
                  <div key={key} className="border-b py-1">
                    <dt>{t(`system.${key}`)}</dt>
                    <dd className="font-medium">
                      {optional
                        ? data[key]
                          ? t('system.enabled')
                          : t('system.off')
                        : data[key]
                          ? 'OK'
                          : t('system.problem')}
                    </dd>
                  </div>
                );
              }
            )}
          </dl>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy} onClick={() => void run(false)}>
            {t('system.check')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy || report?.smtp === false}
            onClick={() => void run(true)}
          >
            {t('system.send')}
          </Button>
          {data && (
            <a
              className="self-center text-sm underline"
              download="bazarpro.json"
              href={
                'data:application/json;charset=utf-8,' +
                encodeURIComponent(JSON.stringify({ version, mode, ...data }, null, 2))
              }
            >
              {t('system.download')}
            </a>
          )}
        </div>
        <p role="status" className="text-sm">
          {message}
        </p>
      </div>
    </details>
  );
}
