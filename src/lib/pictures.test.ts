import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pictureSources } from './pictures';

const file = 'https://app.test/api/files/0f8fad5b-d9cb-469f-a165-70867728950e';

describe('pictureSources', () => {
  it('offers the browser every width of a stored picture', () => {
    expect(pictureSources(file, '48px')).toEqual({
      sizes: '48px',
      srcSet: `${file}?w=160 160w, ${file}?w=400 400w, ${file}?w=800 800w, ${file}?w=1600 1600w`,
      src: `${file}?w=800`,
    });
    // The web app has the backend on its own origin
    expect(pictureSources('/api/files/f1', '48px').src).toBe('/api/files/f1?w=800');
  });

  it('leaves other pictures alone', () => {
    for (const src of ['blob:1', 'data:image/png;base64,AA', '/images/covers/ski.webp']) {
      expect(pictureSources(src, '48px')).toEqual({ src });
    }
    expect(pictureSources(file, undefined)).toEqual({ src: file });
  });

  it('names the widths the backend has', () => {
    const backend = readFileSync('backend/src/previews.rs', 'utf8');
    const widths = /WIDTHS: \[u32; \d+\] = \[([\d, ]+)\]/.exec(backend)?.[1].split(', ');
    const { srcSet } = pictureSources(file, '48px');
    expect(srcSet?.split(', ').map((entry) => entry.split(' ')[1])).toEqual(
      widths?.map((width) => `${width}w`)
    );
  });
});
