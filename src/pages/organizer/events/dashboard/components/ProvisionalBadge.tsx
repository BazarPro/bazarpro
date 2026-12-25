import { useTranslation } from 'react-i18next';
import { Badge } from '../../../../../components/ui/badge';
import { InfoTip } from '../../../../../components/ui/info-tip';

/** "Vorläufig" next to a heading, with the reasons behind the (i) (useProvisional). */
export function ProvisionalBadge({ reasons }: { reasons: string[] }) {
  const { t } = useTranslation('organizer');
  if (reasons.length === 0) return null;
  return (
    <span
      className="inline-flex items-center gap-1 font-sans tracking-normal"
      data-testid="provisional"
    >
      <Badge variant="warning">{t('cashiers.provisional')}</Badge>
      <InfoTip label={t('cashiers.provisionalTitle')}>{reasons.join(' ')}</InfoTip>
    </span>
  );
}
