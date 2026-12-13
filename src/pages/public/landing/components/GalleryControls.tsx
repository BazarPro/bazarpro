import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { useDemoGallery } from '../hooks/useDemoGallery';
import { useTranslation } from 'react-i18next';
import { cn } from '../../../../lib/utils';

export function GalleryControls({
  gallery,
  titles,
  steps = false,
}: {
  gallery: ReturnType<typeof useDemoGallery>;
  titles: string[];
  steps?: boolean;
}) {
  const { t } = useTranslation('landing');
  const { move, active, select } = gallery;
  const button =
    'grid size-10 shrink-0 cursor-pointer place-items-center rounded-full border bg-card text-primary shadow-sm transition-colors hover:bg-primary hover:text-primary-foreground';
  return (
    <div className="mx-auto flex w-full max-w-sm items-center justify-between gap-1">
      <button
        type="button"
        className={button}
        aria-label={t(steps ? 'process.previous' : 'features.previous')}
        onClick={() => move(-1)}
      >
        <ChevronLeft className="size-5" />
      </button>
      <div className="flex min-w-0 items-center">
        {titles.map((title, i) => (
          <button
            type="button"
            key={title}
            aria-label={t('process.stepLabel', { number: i + 1, title })}
            aria-current={i === active ? 'step' : undefined}
            onClick={() => select(i)}
            className="group grid h-10 w-6 cursor-pointer place-items-center sm:w-8"
          >
            <span
              className={cn(
                'h-2 rounded-full motion-safe:transition-all',
                active === i
                  ? 'w-5 bg-primary'
                  : 'w-2 bg-muted-foreground/35 group-hover:bg-primary'
              )}
            />
          </button>
        ))}
      </div>
      <button
        type="button"
        className={button}
        aria-label={t(steps ? 'process.next' : 'features.next')}
        onClick={() => move(1)}
      >
        <ChevronRight className="size-5" />
      </button>
    </div>
  );
}
