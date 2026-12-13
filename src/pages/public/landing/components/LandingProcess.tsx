import { useTranslation } from 'react-i18next';
import { GalleryControls } from './GalleryControls';
import { useDemoGallery } from '../hooks/useDemoGallery';
import {
  CheckInScene,
  PhotoScene,
  PickupScene,
  SellScene,
  SettlementScene,
  TagScene,
} from './demo/ProcessVisuals';

const steps = [
  { id: 'photo', group: 'sellerHome', Scene: PhotoScene },
  { id: 'tag', group: 'sellerHome', Scene: TagScene },
  { id: 'checkIn', group: 'organizerEvent', Scene: CheckInScene },
  { id: 'sell', group: 'organizerEvent', Scene: SellScene },
  { id: 'settlement', group: 'organizerEvent', Scene: SettlementScene },
  { id: 'pickup', group: 'sellerAfter', Scene: PickupScene },
] as const;

export function LandingProcess() {
  const { t } = useTranslation('landing');
  const gallery = useDemoGallery(steps.length);
  const { id, group, Scene } = steps[gallery.active];
  const titles = steps.map((step) => t(`process.steps.${step.id}.title`));
  return (
    <section
      id="process-section"
      aria-labelledby="process-title"
      className="mx-auto mt-14 max-w-6xl scroll-mt-20 sm:mt-20"
    >
      <p className="text-center text-sm font-bold uppercase tracking-wider text-primary">
        {t('process.eyebrow')}
      </p>
      <h2
        id="process-title"
        className="mb-7 mt-3 text-balance text-center text-3xl font-bold tracking-tight sm:text-4xl"
      >
        {t('process.title')}
      </h2>
      <div
        {...gallery.swipe}
        className="grid overflow-hidden rounded-[2rem] border bg-card shadow-sm lg:grid-cols-[2fr_3fr]"
      >
        <div className="flex flex-col justify-center gap-5 p-5 sm:p-8 lg:p-10">
          <GalleryControls gallery={gallery} titles={titles} steps />
          <div aria-live="polite" aria-atomic="true">
            <div key={id} className="landing-fade-up space-y-3">
              <p className="flex items-center gap-2 text-xs font-semibold text-primary sm:text-sm">
                <span className="shrink-0 whitespace-nowrap rounded-full bg-primary/10 px-2.5 py-1 tabular-nums">
                  {gallery.active + 1} / {steps.length}
                </span>
                {t(`process.groups.${group}`)}
              </p>
              <h3 className="text-balance text-2xl font-extrabold tracking-tight sm:text-3xl">
                {titles[gallery.active]}
              </h3>
              <p className="text-pretty leading-relaxed text-muted-foreground">
                {t(`process.steps.${id}.description`)}
              </p>
            </div>
          </div>
        </div>
        <div
          key={id}
          aria-hidden="true"
          className="landing-fade-up flex min-h-96 min-w-0 items-center justify-center bg-gradient-to-br from-primary/10 via-muted/60 to-primary/5 px-3 py-6 sm:min-h-[29rem] sm:p-8"
        >
          <Scene />
        </div>
      </div>
    </section>
  );
}
