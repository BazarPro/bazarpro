import { StorageImage, type StorageImageProps } from './StorageImage';
import { FallbackImage } from './fallback-image';

type ImageWithFallbackProps = Omit<StorageImageProps, 'storageId'> &
  Partial<Pick<StorageImageProps, 'storageId'>>;

export function ImageWithFallback({ storageId, src, ...props }: ImageWithFallbackProps) {
  return storageId ? (
    <StorageImage storageId={storageId} {...props} />
  ) : (
    <FallbackImage src={src} {...props} />
  );
}
