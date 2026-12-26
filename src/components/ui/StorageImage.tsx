import type { ImgHTMLAttributes } from 'react';
import { useApiClient } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { FallbackImage } from './fallback-image';

export interface StorageImageProps extends ImgHTMLAttributes<HTMLImageElement> {
  storageId: Id<'_storage'>;
  /** How wide the picture is shown, e.g. "48px" or "50vw": decides which copy is loaded */
  sizes: string;
}

/**
 * A stored picture by its id. Loaded once it comes near the screen; one that is seen
 * right away (the picture at the top of a page) takes `loading="eager"`.
 */
export function StorageImage({ storageId, ...props }: StorageImageProps) {
  return <FallbackImage loading="lazy" {...props} src={useApiClient().fileUrl(storageId)} />;
}
