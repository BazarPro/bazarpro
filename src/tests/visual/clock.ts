/**
 * The moment the visual tests live in (playwright.visual.config.ts): the backend, Postgres
 * and the demo data run on a clock moved to it (scripts/visual/faketime.sh), the browser
 * shows it as its time. A Saturday in March, outside daylight saving time, late enough in
 * the morning for the demo bazaars of today to be running.
 */
export const VISUAL_NOW = Date.parse('2027-03-13T10:00:00Z');

/**
 * The time the pages see: a few minutes after the demo data was seeded at VISUAL_NOW, so
 * nothing in it lies in the future of the browser.
 */
export const VISUAL_BROWSER_NOW = VISUAL_NOW + 5 * 60_000;
