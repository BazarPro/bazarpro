import { expect, test, type Page } from '@playwright/test';
import { createShowcase } from '../helpers/features';

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true });

const photo = (page: Page) =>
  page.locator('.pswp__item[aria-hidden="false"] .pswp__img:not(.pswp__img--placeholder)');
const width = async (page: Page) => (await photo(page).boundingBox())?.width ?? 0;

test('a photo fills the phone, however small it is, and zooms by double tap', async ({
  page,
}, testInfo) => {
  const { products } = createShowcase(testInfo, 'Photos');
  await page.goto(`/products/view/${products.trekking}`);
  await page.getByRole('button', { name: 'Bild groß anzeigen' }).tap({ timeout: 20_000 });
  await expect(photo(page)).toBeVisible({ timeout: 20_000 });
  // As wide as the screen, or as high for a narrow photo
  await expect
    .poll(async () => {
      const box = await photo(page).boundingBox();
      return !!box && (Math.abs(box.width - 390) < 2 || Math.abs(box.height - 844) < 2);
    })
    .toBe(true);
  const before = await width(page);

  await page.touchscreen.tap(195, 420);
  await page.touchscreen.tap(195, 420);
  await expect.poll(() => width(page)).toBeGreaterThan(before * 2);
  // The photo grew, not the page around it
  expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);

  await page.getByRole('button', { name: 'Schließen' }).tap();
  await expect(page.locator('.pswp')).toHaveCount(0);
});
