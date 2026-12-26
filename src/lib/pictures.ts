/**
 * Stored pictures in the size they are shown in. The backend makes smaller copies of each
 * picture (backend/src/previews.rs), the browser picks one by the width of its place and
 * the density of the screen.
 */

/** As in backend/src/previews.rs */
const WIDTHS = [160, 400, 800, 1600];

/** Files of the backend; not local previews, templates or pictures of other sites */
const STORED_FILE = /\/api\/files\/[^/?#]+$/;

/**
 * The attributes of an `<img>` for `src`, `sizes` as in HTML: how wide it is shown, e.g.
 * "48px" or "(min-width: 640px) 50vw, 100vw".
 */
export function pictureSources(src: string, sizes: string | undefined) {
  if (!sizes || !STORED_FILE.test(src)) return { src };
  return {
    // Before src: Safari starts loading as soon as it has that
    sizes,
    srcSet: WIDTHS.map((width) => `${src}?w=${width} ${width}w`).join(', '),
    src: `${src}?w=800`,
  };
}
