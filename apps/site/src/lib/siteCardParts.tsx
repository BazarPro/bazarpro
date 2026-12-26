import type { BazaarCardParts } from '@app/components/events/BazaarCard';
import { FallbackImage } from '@app/components/ui/fallback-image';

/** Cards on the site: pictures by their URL, links into the app */
export function siteCardParts(
  app: (path: string) => string,
  images: Record<string, string>
): BazaarCardParts {
  return {
    Picture: ({ event, className, sizes }) => (
      <FallbackImage
        src={(event.coverImage && images[event.coverImage]) || undefined}
        sizes={sizes}
        loading="lazy"
        alt=""
        className={className}
      />
    ),
    Link: ({ event, className, children, 'data-card-link': cardLink }) => (
      <a href={app(`/public-events/${event._id}`)} className={className} data-card-link={cardLink}>
        {children}
      </a>
    ),
  };
}
