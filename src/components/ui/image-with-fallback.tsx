import type React from 'react';
import { StorageImage } from './StorageImage';
import type { Id } from '../../lib/api/types';
import { FallbackImage } from './fallback-image';

interface ImageWithFallbackProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  storageId?: Id<'_storage'>;
}

export function ImageWithFallback({ storageId, src, ...props }: ImageWithFallbackProps) {
  return storageId ? (
    <StorageImage storageId={storageId} {...props} />
  ) : (
    <FallbackImage src={src} {...props} />
  );
}
