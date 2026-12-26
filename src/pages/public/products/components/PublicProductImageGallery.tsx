import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2 } from 'lucide-react';
import { ImageWithFallback } from '../../../../components/ui/image-with-fallback';
import { cn } from '../../../../lib/utils';
import { useTranslation } from 'react-i18next';
import { ProductPlaceholder } from '../../../../components/products/ProductPlaceholder';

const loadViewer = () => import('../../../../lib/photoViewer');

/**
 * Product image gallery: main image, thumbnail strip when multiple images; a tap opens
 * the photos over the whole screen (lib/photoViewer.ts).
 */
interface PublicProductImageGalleryProps {
  images: string[];
  productTitle: string;
  isSold?: boolean;
}

export function PublicProductImageGallery({
  images,
  productTitle,
  isSold,
}: PublicProductImageGalleryProps) {
  const { t } = useTranslation('product');
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  /** Closes the open viewer; undefined while none is open or opening */
  const viewer = useRef<Promise<() => void>>(undefined);
  // Going back leaves the page, the photo must not stay over the next one
  useEffect(() => () => void viewer.current?.then((close) => close()).catch(() => {}), []);

  const currentImage = images[selectedImageIndex] || images[0];
  // Without photos: the item's placeholder, flatter than a photo and not clickable
  if (images.length === 0) {
    return (
      <div
        className={cn(
          'aspect-[4/3] overflow-hidden rounded-2xl border',
          isSold && 'opacity-75 grayscale-[0.5]'
        )}
      >
        <ProductPlaceholder title={productTitle} seed={productTitle} size="lg" />
      </div>
    );
  }

  const step = (delta: number) =>
    setSelectedImageIndex((i) => (i + delta + images.length) % images.length);

  const open = () => {
    if (viewer.current) return;
    viewer.current = loadViewer().then(({ openPhotoViewer }) =>
      openPhotoViewer({
        images,
        index: images.indexOf(currentImage),
        title: productTitle,
        dimmed: isSold,
        texts: {
          close: t('gallery.close'),
          zoom: t('gallery.zoom'),
          previous: t('gallery.previous'),
          next: t('gallery.next'),
          failed: t('gallery.failed'),
        },
        onClose: (index) => {
          viewer.current = undefined;
          setSelectedImageIndex(index);
        },
      })
    );
    // Without internet its code may be missing: the next tap tries again
    viewer.current.catch(() => (viewer.current = undefined));
  };

  return (
    <div className="space-y-3">
      <div
        className={cn(
          'aspect-square bg-muted rounded-2xl overflow-hidden border relative group',
          isSold && 'opacity-75 grayscale-[0.5]'
        )}
      >
        {currentImage ? (
          <>
            <ImageWithFallback
              src={currentImage}
              sizes="(min-width: 1024px) 600px, 100vw"
              alt={productTitle}
              className="w-full h-full object-cover transition-transform group-hover:scale-105"
            />
            {isSold && (
              <div className="absolute inset-0 bg-black/10 flex items-center justify-center pointer-events-none">
                <div className="bg-background/90 backdrop-blur-md px-6 py-3 rounded-full border shadow-xl transform -rotate-3">
                  <span className="text-2xl md:text-4xl font-black tracking-tighter uppercase text-muted-foreground">
                    {t('gallery.sold')}
                  </span>
                </div>
              </div>
            )}
            <div className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity bg-black/50 text-white p-2 rounded-full">
              <Maximize2 className="h-5 w-5" />
            </div>
            <button
              type="button"
              aria-label={t('gallery.open')}
              className="absolute inset-0 cursor-zoom-in rounded-2xl focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring"
              // The code is there by the time the finger is lifted
              onPointerDown={() => void loadViewer().catch(() => {})}
              onClick={open}
            />
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label={t('gallery.previous')}
                  className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-background/80 p-2 shadow backdrop-blur transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
                  onClick={() => step(-1)}
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  aria-label={t('gallery.next')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-background/80 p-2 shadow backdrop-blur transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
                  onClick={() => step(1)}
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
                <div className="absolute bottom-3 right-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">
                  {selectedImageIndex + 1} / {images.length}
                </div>
              </>
            )}
          </>
        ) : (
          <div className="w-full h-full flex items-center justify-center text-muted-foreground">
            {t('gallery.noImage')}
          </div>
        )}
      </div>

      {images.length > 1 && (
        <div className="grid grid-cols-5 gap-2">
          {images.map((url, i) => (
            <div
              key={i}
              className={cn(
                'aspect-square bg-muted rounded-xl overflow-hidden cursor-pointer border transition-colors',
                selectedImageIndex === i
                  ? 'border-primary ring-2 ring-primary ring-offset-1'
                  : 'hover:border-primary',
                isSold && 'grayscale-[0.5]'
              )}
              onClick={() => setSelectedImageIndex(i)}
            >
              <ImageWithFallback
                src={url}
                sizes="(min-width: 1024px) 120px, 20vw"
                alt={`${productTitle} ${i + 1}`}
                className="w-full h-full object-cover"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
