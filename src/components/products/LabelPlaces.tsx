import { useTranslation } from 'react-i18next';
import { LABEL_LAYOUTS, MARGIN_MM, PAGE_HEIGHT, PAGE_WIDTH } from '../../lib/labelLayout';
import { labelsPerPage } from '../../lib/labelSheets';
import { cn } from '../../lib/utils';
import type { LabelFormat } from '../../shared/constants';

/**
 * The places of a label sheet, over its preview: a tap on the first free one, for sheets that
 * are partly used. Those before it are crossed out. The field beside does the same by keyboard.
 */
export function LabelPlaces({
  format,
  startAt,
  onPick,
}: {
  format: LabelFormat;
  startAt: number;
  onPick: (place: number) => void;
}) {
  const { t } = useTranslation('seller');
  const { cols, rows } = LABEL_LAYOUTS[format];
  return (
    <div
      role="group"
      aria-label={t('labels.places')}
      className="absolute grid"
      style={{
        inset: `${(MARGIN_MM / PAGE_HEIGHT) * 100}% ${(MARGIN_MM / PAGE_WIDTH) * 100}%`,
        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
      }}
    >
      {Array.from({ length: labelsPerPage(format) }, (_, index) => {
        const place = index + 1;
        return (
          <button
            key={place}
            type="button"
            tabIndex={-1}
            aria-label={t('labels.place', { place })}
            aria-pressed={place === startAt}
            onClick={() => onPick(place)}
            className={cn(
              'cursor-pointer hover:bg-blue-600/15 hover:ring-2 hover:ring-inset hover:ring-blue-600',
              // Used already: on paper, so the same in both themes
              place < startAt &&
                'border border-slate-300 bg-[repeating-linear-gradient(135deg,#cbd5e1_0_1px,transparent_1px_7px)]'
            )}
          />
        );
      })}
    </div>
  );
}
