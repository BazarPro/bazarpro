import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { normalizeImageForUpload } from './imageProcessing';

/** An image of the given size; with `broken` it fails to load. */
function fakeImage(width: number, height: number, broken = false) {
  return class {
    width = width;
    height = height;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_: string) {
      setTimeout(() => (broken ? this.onerror?.() : this.onload?.()), 0);
    }
  };
}

let drawn: { width: number; height: number } | null;
let toBlobResult: Blob | null;
/** What the browser can write; WebP is missing in Safari */
let formats: string[];
/** The alpha values of the picture */
let alpha: number[];

beforeEach(() => {
  drawn = null;
  toBlobResult = new Blob(['x'], { type: 'image/webp' });
  formats = ['image/webp', 'image/jpeg', 'image/png'];
  alpha = [255, 255];
  vi.stubGlobal('URL', {
    ...URL,
    createObjectURL: vi.fn(() => 'blob:1'),
    revokeObjectURL: vi.fn(),
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    const { width, height } = this;
    return {
      drawImage: () => {
        drawn = { width, height };
      },
      getImageData: () => ({ data: alpha.flatMap((value) => [0, 0, 0, value]) }),
    } as never;
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback, type = '') => {
    const made = formats.includes(type) ? type : 'image/png';
    const size = made === 'image/png' ? 2000 : 100;
    callback(toBlobResult && new Blob(['x'.repeat(size)], { type: made }));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const photo = new File(['raw'], 'Kinderwagen.jpeg', { type: 'image/jpeg' });

describe('normalizeImageForUpload', () => {
  test('scales large photos into the box and stores them as WebP', async () => {
    vi.stubGlobal('Image', fakeImage(4000, 3000));
    const file = await normalizeImageForUpload(photo);
    expect(drawn).toEqual({ width: 1600, height: 1200 });
    expect(file.name).toBe('Kinderwagen.webp');
    expect(file.type).toBe('image/webp');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
  });

  test('keeps small photos at their size, with other formats on request', async () => {
    vi.stubGlobal('Image', fakeImage(300, 200));
    expect((await normalizeImageForUpload(photo, { mimeType: 'image/jpeg' })).name).toBe(
      'Kinderwagen.jpg'
    );
    expect(drawn).toEqual({ width: 300, height: 200 });
    expect((await normalizeImageForUpload(photo, { mimeType: 'image/png' })).name).toBe(
      'Kinderwagen.png'
    );
  });

  test('makes a JPEG where the browser has no WebP, not a PNG of 2 MB', async () => {
    vi.stubGlobal('Image', fakeImage(4000, 3000));
    formats = ['image/jpeg', 'image/png'];
    const file = await normalizeImageForUpload(photo);
    expect(file.name).toBe('Kinderwagen.jpg');
    expect(file.type).toBe('image/jpeg');
    // A screenshot without see-through parts as well
    const screenshot = new File(['raw'], 'Foto.png', { type: 'image/png' });
    expect((await normalizeImageForUpload(screenshot)).type).toBe('image/jpeg');
  });

  test('keeps the PNG of a logo with see-through parts, named as what it is', async () => {
    vi.stubGlobal('Image', fakeImage(300, 300));
    formats = ['image/jpeg', 'image/png'];
    alpha = [255, 0];
    const logo = new File(['raw'], 'Logo.webp', { type: 'image/webp' });
    const file = await normalizeImageForUpload(logo);
    expect(file.name).toBe('Logo.png');
    expect(file.type).toBe('image/png');
  });

  test('reports images that cannot be loaded or processed', async () => {
    vi.stubGlobal('Image', fakeImage(10, 10, true));
    await expect(normalizeImageForUpload(photo)).rejects.toThrow('Could not load the image.');

    vi.stubGlobal('Image', fakeImage(10, 10));
    toBlobResult = null;
    await expect(normalizeImageForUpload(photo)).rejects.toThrow('Could not process the image.');

    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    await expect(normalizeImageForUpload(photo)).rejects.toThrow('canvas context');
  });
});
