import { chromium } from 'playwright';
import { existsSync, readFileSync } from 'node:fs';
const { event } = JSON.parse(readFileSync(new URL('../.data.json', import.meta.url)));
const browser = await chromium.launch();
const end = Date.now() + (+process.env.SECONDS_LOAD + 20) * 1000;
const samples = [];
let failures = 0;
try {
  await Promise.all(
    Array.from({ length: +process.env.BROWSERS }, async (_, i) => {
      const page = await browser.newPage({
        ignoreHTTPSErrors: true,
        viewport: { width: 390, height: 844 },
        locale: 'de-DE',
      });
      page.setDefaultTimeout(12000);
      page.on('pageerror', () => failures++);
      await page.waitForTimeout(i * 500);
      do {
        try {
          const start = Date.now();
          await page.goto('https://127.0.0.1:18443/public-events/' + event + '/products', {
            waitUntil: 'domcontentloaded',
          });
          const card = page.locator('#products-start a').first();
          await card.waitFor();
          samples.push(Date.now() - start);
          const search = page.locator('input[placeholder]:visible').first();
          const term = (await card.locator('h3').innerText()).slice(0, 4);
          await search.fill(term);
          await page.waitForURL((url) => url.searchParams.get('q') === term);
          await card.waitFor();
          await page.mouse.wheel(0, 600);
          await page.waitForTimeout(1000);
          await card.click();
          await page.waitForURL('**/products/view/*');
          await page.goBack();
          await card.waitFor();
        } catch (error) {
          console.error(
            error.message.slice(0, 250),
            page.url(),
            await page.title().catch(() => '')
          );
          failures++;
        }
        await page.waitForTimeout(3000);
      } while (Date.now() < end && !existsSync(process.env.STOP_FILE));
    })
  );
} finally {
  await browser.close();
  console.log(JSON.stringify({ samples, failures }));
}
if (!samples.length || failures) process.exitCode = 1;
