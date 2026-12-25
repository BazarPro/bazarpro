import { useTranslation } from 'react-i18next';
import { InfoTip } from '../ui/info-tip';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';

interface Account {
  productCount: number;
  hiddenProductCount: number;
  visibleQuestionCount: number;
  openContentReportCount: number;
  events: { hidden: boolean }[];
}

/** Whether a ban also takes the items and questions of the account out of sight. */
export function BanContentChoice({
  account,
  checked,
  onChange,
}: {
  account: Account;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  const products = account.productCount - account.hiddenProductCount;
  const questions = account.visibleQuestionCount;
  const events = account.events.filter((event) => !event.hidden).length;
  const what = [
    products > 0 && t('moderate.ban.products', { count: products }),
    questions > 0 && t('moderate.ban.questions', { count: questions }),
  ].filter(Boolean);

  return (
    <div className="space-y-2 text-sm">
      {what.length > 0 && (
        <>
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-1.5">
              <Label htmlFor="ban-content" className="leading-snug">
                {t('moderate.ban.hideContent')}
              </Label>
              <InfoTip>{t('moderate.ban.info')}</InfoTip>
            </div>
            <Switch
              id="ban-content"
              checked={checked}
              onCheckedChange={(value) => onChange(value === true)}
              aria-describedby="ban-content-hint"
            />
          </div>
          <p id="ban-content-hint" className="text-xs text-muted-foreground">
            {checked
              ? what.join(t('moderate.ban.and'))
              : t('moderate.ban.staysVisible', { what: what.join(t('moderate.ban.and')) })}
            {checked &&
              account.openContentReportCount > 0 &&
              ` ${t('moderate.ban.reports', { count: account.openContentReportCount })}`}
          </p>
        </>
      )}
      {events > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('moderate.ban.events', { count: events })}
        </p>
      )}
    </div>
  );
}
