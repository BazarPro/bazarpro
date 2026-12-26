import PhotoSwipe from 'photoswipe';
import 'photoswipe/style.css';
import './photoViewer.css';
import { pictureSources } from './pictures';

/**
 * Photos over the whole screen: pinch or double tap to zoom, swipe for the next one, pull
 * down to close. A module of its own, loaded when the first photo is opened.
 */

/** Any size: only the shape counts, so small photos fill the screen as well */
const LONG_SIDE = 4000;

export interface PhotoViewerOptions {
  /** Addresses of the photos */
  images: string[];
  index: number;
  title: string;
  texts: { close: string; zoom: string; previous: string; next: string; failed: string };
  /** Paler, e.g. of a sold item */
  dimmed?: boolean;
  /** With the photo shown last */
  onClose: (index: number) => void;
}

/** Width by height, from the smallest copy; a photo that does not load gets a common shape. */
async function shapeOf(src: string): Promise<number> {
  const image = new Image();
  image.src = pictureSources(src, '1px').srcSet?.split(' ')[0] ?? src;
  await image.decode().catch(() => undefined);
  return image.naturalWidth / image.naturalHeight || 4 / 3;
}

/** Opens the viewer; the answer closes it at once, e.g. when the page is left. */
export async function openPhotoViewer(options: PhotoViewerOptions): Promise<() => void> {
  const { images, index, title, texts, dimmed, onClose } = options;
  const shapes = await Promise.all(images.map(shapeOf));
  const viewer = new PhotoSwipe({
    dataSource: images.map((image, i) => {
      const { src, srcSet } = pictureSources(image, '100vw');
      return {
        src,
        srcset: srcSet,
        width: Math.round(LONG_SIDE * Math.min(1, shapes[i])),
        height: Math.round(LONG_SIDE / Math.max(1, shapes[i])),
        alt: images.length > 1 ? `${title} ${i + 1}` : title,
      };
    }),
    index,
    // As large as the screen allows, without a margin
    initialZoomLevel: 'fit',
    // Double tap, then as far as two fingers go
    secondaryZoomLevel: ({ fit }) => fit * 2.5,
    maxZoomLevel: ({ fit }) => fit * 6,
    bgOpacity: 1,
    loop: images.length > 2,
    showHideAnimationType: 'fade',
    mainClass: dimmed ? 'pswp--dimmed' : undefined,
    closeTitle: texts.close,
    zoomTitle: texts.zoom,
    arrowPrevTitle: texts.previous,
    arrowNextTitle: texts.next,
    errorMsg: texts.failed,
  });
  viewer.on('firstUpdate', () => viewer.element?.setAttribute('aria-label', title));
  viewer.on('close', () => onClose(viewer.currIndex));
  viewer.init();
  return () => viewer.destroy();
}
