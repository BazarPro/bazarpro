import { Link } from 'react-router-dom';
import { ImageWithFallback } from '../ui/image-with-fallback';
import type { BazaarCardParts } from './BazaarCard';

/** The bazaar card in the app: the picture by query, the link by the router */
export const APP_CARD_PARTS: BazaarCardParts = {
  Picture: ({ event, className, sizes }) => (
    <ImageWithFallback storageId={event.coverImage} sizes={sizes} alt="" className={className} />
  ),
  Link: ({ event, from, to, ...props }) => (
    <Link to={to ?? `/public-events/${event._id}`} state={{ from }} {...props} />
  ),
};
