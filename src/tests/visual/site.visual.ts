import { test, expect, snap } from './fixtures';

/**
 * The marketing site of bazarpro.de (apps/site), built and served like in production
 * (playwright.visual.config.ts), with the bazaars of the demo data from the backend.
 */
const SITE = process.env.VISUAL_SITE_URL!;

const PAGES = [
  ['landing', '/'],
  ['landing-en', '/en'],
  ['features', '/features'],
  ['pricing', '/pricing'],
  ['about', '/about'],
  ['kinderbasar', '/kinderbasar'],
  ['kleiderbasar', '/kleiderbasar'],
  ['skibasar', '/skibasar'],
  ['fahrradboerse', '/fahrradboerse'],
  ['comparison', '/vergleich'],
  ['switching', '/umstieg'],
  ['contact', '/contact'],
] as const;

for (const [name, path] of PAGES) {
  test(`site ${name}`, async ({ page }) => {
    // Screenshot animation controls do not stop the demos' JavaScript timers
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${SITE}${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (name.startsWith('landing')) {
      // The list loads when it comes into view
      await page
        .getByRole('heading', { name: /Aktuelle Veranstaltungen|Upcoming events/ })
        .scrollIntoViewIfNeeded();
      await expect(page.locator('[data-landing-event-card]').first()).toBeVisible();
    }
    // The year of the static pages is the one they were built in, on the real clock
    await page.locator('footer').evaluate((footer) => {
      const texts = document.createTreeWalker(footer, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const text = texts.currentNode;
        text.textContent = text.textContent!.replace(/\b20\d\d\b/, '2027');
      }
    });
    await snap(page, `site-${name}`);
  });
}
