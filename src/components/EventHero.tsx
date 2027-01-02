import { Calendar, MapPin } from 'lucide-react';
import { ImageWithFallback } from './ui/image-with-fallback';
import type { Id } from '../lib/api/types';
import { formatDateRangeDE } from '../lib/utils';
import { cn } from '../lib/utils';
import { useTranslation } from 'react-i18next';

interface EventHeroProps {
  title: string;
  coverImage?: Id<'_storage'>;
  startDate: number;
  endDate: number;
  location: string;
  maxHeightClassName?: string;
  imageClassName?: string;
  publicEventButton?: React.ReactNode;
  children?: React.ReactNode;
  isPast?: boolean;
  /** Above the title in tag yellow, e.g. "Läuft gerade · bis 19 Uhr" */
  status?: React.ReactNode;
}

export function EventHero({
  title,
  coverImage,
  startDate,
  endDate,
  location,
  maxHeightClassName,
  imageClassName,
  publicEventButton,
  children,
  isPast,
  status,
}: EventHeroProps) {
  const { t } = useTranslation('events');
  const hasActions = publicEventButton || children;

  return (
    // The picture lies behind; the box grows with the text, e.g. a long title on phones.
    // One column as wide as the box: the minimum height in the picture's shape would
    // make it wider than a phone and cut the text off at the right.
    <div className="relative mb-8 grid grid-cols-1 overflow-hidden rounded-xl bg-muted">
      <div
        aria-hidden
        className={cn(
          'col-start-1 row-start-1 w-full aspect-[16/10] md:aspect-[21/9] max-h-[800px] min-h-[260px] md:min-h-[380px]',
          maxHeightClassName
        )}
      />
      <div className="absolute inset-0 overflow-hidden">
        <ImageWithFallback
          alt={title}
          storageId={coverImage}
          sizes="(min-width: 1088px) 1024px, 100vw"
          loading="eager"
          className={cn(
            'absolute inset-0 block w-full h-full object-cover transition-all duration-500',
            isPast && 'grayscale opacity-75 scale-105',
            imageClassName
          )}
        />
        {isPast && (
          <div className="absolute inset-0 bg-black/20 backdrop-blur-[2px] flex items-center justify-center">
            <div className="bg-background/90 backdrop-blur-md px-6 py-3 rounded-full border shadow-xl transform -rotate-2">
              <span className="text-xl md:text-3xl font-black tracking-tighter uppercase text-muted-foreground">
                {t('hero.ended')}
              </span>
            </div>
          </div>
        )}
      </div>
      <div className="relative col-start-1 row-start-1 bg-gradient-to-t from-black/85 via-black/55 to-black/15 flex items-end">
        <div className="p-6 pt-10 md:p-10 text-white w-full flex flex-col md:flex-row md:items-end justify-between gap-4">
          {/* A long word breaks instead of pushing the button out of the picture (#496) */}
          <div className="min-w-0 wrap-anywhere">
            {status && (
              <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-bold text-success-soft-foreground shadow">
                {status}
              </span>
            )}
            <h1 className="text-2xl md:text-4xl font-semibold tracking-tight mb-3 leading-tight text-balance hyphens-auto">
              {title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm md:text-base opacity-90">
              {/* Icons at the first line, also where the address takes several */}
              <div className="flex items-start gap-2">
                <Calendar className="mt-0.5 h-4 w-4 shrink-0 md:h-5 md:w-5" />
                <span>{formatDateRangeDE(startDate, endDate)}</span>
              </div>
              <div className="flex min-w-0 items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 md:h-5 md:w-5" />
                <span className="min-w-0">{location}</span>
              </div>
            </div>
          </div>
          {hasActions && (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center md:max-w-1/2 md:shrink-0">
              {publicEventButton}
              {children}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
