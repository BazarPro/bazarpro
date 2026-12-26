export const IMAGE_UPLOAD_MIME_TYPE = 'image/webp';
export const IMAGE_UPLOAD_MAX_WIDTH = 1600;
export const IMAGE_UPLOAD_MAX_HEIGHT = 1200;
export const IMAGE_UPLOAD_QUALITY = 0.82;

interface NormalizeImageOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  mimeType?: string;
}

function extensionForMimeType(mimeType: string): string {
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/png') return 'png';
  return 'img';
}

function fileNameForMimeType(originalName: string, mimeType: string): string {
  const baseName = originalName.replace(/\.[^/.]+$/, '');
  const extension = extensionForMimeType(mimeType);
  return `${baseName}.${extension}`;
}

async function loadImage(file: File): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(file);

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not load the image.'));
      img.src = objectUrl;
    });
    return image;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Could not process the image.'));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality
    );
  });
}

/** Whether a picture has see-through parts, e.g. a logo; photos never do. */
function hasTransparency(context: CanvasRenderingContext2D, width: number, height: number) {
  const { data } = context.getImageData(0, 0, width, height);
  for (let alpha = 3; alpha < data.length; alpha += 4) if (data[alpha] < 255) return true;
  return false;
}

/**
 * The canvas in the wanted format. Safari and every browser on iPhones cannot write WebP
 * and hand out a PNG without a word, a photo then has 2 MB instead of 100 KB: JPEG instead,
 * except where that would turn see-through parts black.
 */
async function encode(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  original: File,
  mimeType: string,
  quality: number
): Promise<Blob> {
  const blob = await canvasToBlob(canvas, mimeType, quality);
  if (blob.type === mimeType || blob.type !== 'image/png') return blob;
  if (original.type !== 'image/jpeg' && hasTransparency(context, canvas.width, canvas.height)) {
    return blob;
  }
  const jpeg = await canvasToBlob(canvas, 'image/jpeg', quality);
  // Drawings with few colors are smaller as PNG
  return jpeg.size < blob.size ? jpeg : blob;
}

export async function normalizeImageForUpload(
  file: File,
  options: NormalizeImageOptions = {}
): Promise<File> {
  const maxWidth = options.maxWidth ?? IMAGE_UPLOAD_MAX_WIDTH;
  const maxHeight = options.maxHeight ?? IMAGE_UPLOAD_MAX_HEIGHT;
  const quality = options.quality ?? IMAGE_UPLOAD_QUALITY;
  const mimeType = options.mimeType ?? IMAGE_UPLOAD_MIME_TYPE;

  const image = await loadImage(file);
  const scale = Math.min(1, maxWidth / image.width, maxHeight / image.height);
  const targetWidth = Math.max(1, Math.round(image.width * scale));
  const targetHeight = Math.max(1, Math.round(image.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Could not create a canvas context.');
  }

  context.drawImage(image, 0, 0, targetWidth, targetHeight);
  const blob = await encode(canvas, context, file, mimeType, quality);

  // What the browser made, not what was asked for
  return new File([blob], fileNameForMimeType(file.name, blob.type), {
    type: blob.type,
    lastModified: Date.now(),
  });
}
