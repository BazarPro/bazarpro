import { useMemo, useState } from 'react';
import { useMarketing } from '@app/components/marketing/marketingEnv';
import { api } from '@app/lib/api/functions';
import type { Id } from '@app/lib/api/types';
import { LandingEventsSection } from '@app/pages/public/landing/components/LandingEventsSection';
import type { Locale } from '@app/shared/constants';
import { siteCardParts } from '../lib/siteCardParts';
import { usePublicData } from '../lib/usePublicData';
import { IslandRoot } from './IslandRoot';

export const NAMESPACES = ['common', 'landing', 'events'] as const;

/**
 * The upcoming bazaars on the start page, live from the app's backend: the build renders
 * the skeleton, the browser loads the list. Cards lead to the bazaar's page in the app.
 */
export default function LandingEvents({ locale }: { locale: Locale }) {
  return (
    <IslandRoot locale={locale} namespaces={NAMESPACES}>
      <Events />
    </IslandRoot>
  );
}

function Events() {
  const { app } = useMarketing();
  const [includePast, setIncludePast] = useState(false);
  const events = usePublicData(api.events.get, { includePast });
  const categories = usePublicData(api.categories.getAllCategories, {});

  // All pictures in one query, before the cards show (no empty frames)
  const covers = useMemo(
    () => (events.data ?? []).flatMap((event) => (event.coverImage ? [event.coverImage] : [])),
    [events.data]
  );
  const urls = usePublicData(
    api.products.getImageUrls,
    covers.length > 0 ? { storageIds: covers } : 'skip'
  );
  const images = useMemo(
    () =>
      Object.fromEntries(covers.map((id: Id<'_storage'>, index) => [id, urls.data?.[index] ?? ''])),
    [covers, urls.data]
  );
  const card = useMemo(() => siteCardParts(app, images), [app, images]);
  // Without pictures the cards still work, just with the empty frame
  const ready = events.data !== undefined && (covers.length === 0 || urls.data || urls.failed);

  return (
    <LandingEventsSection
      events={ready ? events.data : undefined}
      categories={categories.data}
      includePast={includePast}
      onIncludePastChange={setIncludePast}
      failed={events.failed}
      card={card}
    />
  );
}
