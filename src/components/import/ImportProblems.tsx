import { Notice } from '../../components/ui/notice';
import { useTranslation } from 'react-i18next';

/** Shown problems; the rest is counted */
const MAX_LISTED = 20;

/** The rows of a file that are left out, each with its line and the reason. */
export function ImportProblems({ problems }: { problems: { line: number; text: string }[] }) {
  const { t } = useTranslation('organizer');
  if (problems.length === 0) return null;
  return (
    <Notice variant="destructive" title={t('walkIn.import.skipped', { count: problems.length })}>
      <ul className="mt-1 list-disc pl-5">
        {problems.slice(0, MAX_LISTED).map(({ line, text }) => (
          <li key={line}>{t('walkIn.import.line', { line, problem: text })}</li>
        ))}
      </ul>
      {problems.length > MAX_LISTED && (
        <p className="mt-1">
          {t('walkIn.import.moreProblems', { count: problems.length - MAX_LISTED })}
        </p>
      )}
    </Notice>
  );
}
