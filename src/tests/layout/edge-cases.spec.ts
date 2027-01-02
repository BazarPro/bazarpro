import { test, expect, type Page, type TestInfo } from '@playwright/test';

/**
 * The edge cases of the demo data (backend/src/demo/extended/edge.rs) on a small phone:
 * long titles and addresses, words longer than the screen, a registration that opens
 * later, many postal codes and fee groups, pictures as panorama, tower and tiny icon.
 * Every page is checked for what breaks a layout: the page scrolling sideways, text
 * running out of its button or badge or cut off by its card, and pictures stretched out
 * of shape; also with the large text a phone may be set to. Each page is attached as a
 * screenshot in the light and the dark theme and with large text (test-results, or the
 * HTML report with `--reporter=html`). The pages for visitors are checked on a laptop
 * screen as well, where cards in a row are narrower than on a phone.
 */

const ORGANIZER = 'grenzfall.veranstalterin@example.org';
const SELLER = 'grenzfall.verkaeufer@example.org';
const LONG_TITLE = /^Großer Kinderkleider-, Spielzeug-/;
const WORD_TITLE = 'Kinderkleidungsundspielzeugsecondhandbasarderelterninitiative';

type Problem = { kind: string; element: string; detail: string };

/**
 * What breaks the layout, found in the page: the page wider than the screen, elements
 * reaching out of it, text running out of a button, link or badge, stretched pictures.
 * Elements inside something that scrolls or clips sideways do not count, nor hidden ones.
 */
async function findProblems(page: Page): Promise<Problem[]> {
  return page.evaluate(() => {
    const problems: { kind: string; element: string; detail: string }[] = [];
    const width = document.documentElement.clientWidth;
    const describe = (el: Element) => {
      const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
      const id = el.getAttribute('data-testid') ?? el.getAttribute('aria-label') ?? '';
      // A few classes help to find the component
      const classes = String(el.getAttribute('class') ?? '')
        .split(' ')
        .slice(0, 4)
        .join('.');
      return `<${el.tagName.toLowerCase()}${id ? ` ${id}` : ''}${classes ? ` .${classes}` : ''}> ${text}`;
    };
    const outside = (rect: DOMRect) => rect.right > width + 1 || rect.left < -1;
    /** Cut off or scrollable by an ancestor that itself stays on the screen */
    const contained = (el: Element) => {
      for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.position === 'fixed') return true;
        const clips = ['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowX);
        if (clips && !outside(node.getBoundingClientRect())) return true;
      }
      return false;
    };
    /**
     * Seen on the screen; icons count although screen readers skip them, and also with
     * no width left (squeezed to nothing by text next to them, which is what we look for)
     */
    const visible = (el: Element, { icon = false } = {}) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return (
        style.visibility !== 'hidden' &&
        style.display !== 'none' &&
        Number(style.opacity) > 0 &&
        (icon || rect.width > 0) &&
        rect.height > 0 &&
        !el.closest(icon ? '.sr-only' : '[aria-hidden="true"], .sr-only')
      );
    };

    if (document.documentElement.scrollWidth > width + 1) {
      problems.push({
        kind: 'page scrolls sideways',
        element: 'html',
        detail: `${document.documentElement.scrollWidth}px wide on a ${width}px screen`,
      });
    }
    // Elements reaching out of the screen; only the innermost, they are the cause
    const out = [...document.body.querySelectorAll('*')].filter(
      (el) =>
        visible(el) &&
        getComputedStyle(el).position !== 'fixed' &&
        outside(el.getBoundingClientRect()) &&
        !contained(el)
    );
    for (const el of out) {
      if (out.some((other) => other !== el && el.contains(other))) continue;
      const rect = el.getBoundingClientRect();
      problems.push({
        kind: 'reaches out of the screen',
        element: describe(el),
        detail: `${Math.round(rect.left)}…${Math.round(rect.right)}px of ${width}px`,
      });
    }
    // Text wider than its box, where the box does not cut it off (a button, a title)
    const hasText = (el: Element) =>
      [...el.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()
      );
    for (const el of document.body.querySelectorAll('*')) {
      if (!hasText(el) || !visible(el) || contained(el)) continue;
      const style = getComputedStyle(el);
      if (style.overflowX !== 'visible' || style.display === 'inline') continue;
      // scrollWidth misses text centered in its box that runs out on both sides
      const box = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      const runsOut = text.left < box.left - 1 || text.right > box.right + 1;
      if ((el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) || runsOut) {
        problems.push({
          kind: 'text runs out of its box',
          element: describe(el),
          detail: `${Math.round(Math.max(el.scrollWidth, text.width))}px of text in ${el.clientWidth}px`,
        });
      }
    }
    // Text cut off by a box that hides what does not fit, without "…" (e.g. a card over a picture)
    for (const el of document.body.querySelectorAll('*')) {
      if (!hasText(el) || !visible(el)) continue;
      const rect = el.getBoundingClientRect();
      for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
        const style = getComputedStyle(node);
        const overflow = style.overflowX;
        if (overflow === 'visible') continue;
        // Shortened on purpose, with "…" (e.g. the logo on the narrowest phones)
        if (style.textOverflow === 'ellipsis') break;
        // A row that scrolls sideways shows the rest when swiped
        if (overflow === 'auto' || overflow === 'scroll') break;
        const box = node.getBoundingClientRect();
        if (rect.right > box.right + 1 || rect.left < box.left - 1) {
          problems.push({
            kind: 'text cut off',
            element: describe(el),
            detail: `${Math.round(rect.left)}…${Math.round(rect.right)}px in a box of ${Math.round(box.left)}…${Math.round(box.right)}px`,
          });
        }
        break;
      }
    }
    // Pictures squeezed: shown in another shape than their own without cropping
    for (const img of document.images) {
      if (!visible(img) || !img.complete || !img.naturalWidth) continue;
      const rect = img.getBoundingClientRect();
      if (rect.width < 24 || rect.height < 24) continue;
      const fit = getComputedStyle(img).objectFit;
      if (fit !== 'fill') continue;
      const shown = rect.width / rect.height;
      const own = img.naturalWidth / img.naturalHeight;
      if (Math.abs(shown / own - 1) > 0.05) {
        problems.push({
          kind: 'picture stretched',
          element: `<img> ${img.alt}`,
          detail: `${img.naturalWidth}×${img.naturalHeight} shown as ${Math.round(rect.width)}×${Math.round(rect.height)}`,
        });
      }
    }
    // Icons squeezed by long text next to them, down to a dot (a flex item without shrink-0)
    for (const svg of document.body.querySelectorAll('svg[viewBox]')) {
      if (!visible(svg, { icon: true })) continue;
      const view = (svg as SVGSVGElement).viewBox.baseVal;
      if (!view?.width || !view.height) continue;
      const rect = svg.getBoundingClientRect();
      // Illustrations keep their shape in a box of another (preserveAspectRatio)
      if (rect.height > 48) continue;
      const shown = rect.width / rect.height;
      const own = view.width / view.height;
      if (Math.abs(shown / own - 1) > 0.2) {
        problems.push({
          kind: 'icon squeezed',
          element: describe(svg.parentElement ?? svg),
          detail: `${Math.round(rect.width)}×${Math.round(rect.height)}px, drawn ${view.width}×${view.height}`,
        });
      }
    }
    // An element and its children report the same overflow: keep the outermost of each text
    return problems.filter(
      (problem, index) =>
        problems.findIndex((p) => p.kind === problem.kind && p.detail === problem.detail) === index
    );
  });
}

/**
 * The passes of every page: both themes, and the light one with large text, as phones
 * set it for people who see less well (Android and iOS scale the text, not the page).
 */
const PASSES = [
  { name: 'light', theme: 'light', textScale: 1 },
  { name: 'dark', theme: 'dark', textScale: 1 },
  { name: 'large-text', theme: 'light', textScale: 1.3 },
] as const;

/** Lets pictures and fonts load, then checks the page and attaches it in every pass. */
async function check(page: Page, testInfo: TestInfo, name: string) {
  const found: string[] = [];
  for (const pass of PASSES) {
    await page.evaluate((value) => localStorage.setItem('bazarpro-theme', value), pass.theme);
    // Without motion: icons in the animated demos are measured at rest, not mid-scale or
    // mid-swing
    await page.emulateMedia({ colorScheme: pass.theme, reducedMotion: 'reduce' });
    await page.reload();
    await page.waitForLoadState('networkidle');
    if (pass.textScale !== 1) {
      // Sizes in rem grow with the root, like with the system's text size
      await page.addStyleTag({
        content: `html { font-size: ${pass.textScale * 100}% !important }`,
      });
    }
    await page.evaluate(async () => {
      await document.fonts.ready;
      // Pictures further down load lazily: scroll through once
      for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight) {
        window.scrollTo(0, y);
        await new Promise((done) => setTimeout(done, 50));
      }
      window.scrollTo(0, 0);
      // Lazy pictures in hidden parts of the page would never load
      for (const img of document.images) img.loading = 'eager';
      await Promise.all(
        [...document.images]
          .filter((img) => !img.complete)
          .map(
            (img) =>
              new Promise((done) => {
                img.addEventListener('load', done, { once: true });
                img.addEventListener('error', done, { once: true });
              })
          )
      );
    });
    await page.waitForTimeout(300);
    const path = testInfo.outputPath(`${name}-${pass.name}.png`);
    await page.screenshot({ path, fullPage: true, animations: 'disabled', caret: 'hide' });
    await testInfo.attach(`${name}-${pass.name}`, { path, contentType: 'image/png' });
    // The themes only change colours; the layout is checked in light and with large text
    if (pass.name !== 'dark') {
      for (const p of await findProblems(page)) {
        found.push(`${pass.name}: ${p.kind}: ${p.element} (${p.detail})`);
      }
    }
  }
  expect.soft(found, `layout of ${name} (${page.url()})`).toEqual([]);
}

async function signIn(page: Page, email: string, role: 'organizer' | 'participant') {
  await page.addInitScript((value) => localStorage.setItem('userRole', value), role);
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill('123456');
  await page.getByTestId('button-login-submit').click();
  await page.waitForURL((url) => url.pathname === '/');
}

/** The address of a bazaar's public page, found in the bazaar search. */
async function publicBazaar(page: Page, title: string | RegExp) {
  await page.goto('/bazaars?q=24582');
  const link = page.getByRole('link', { name: title }).first();
  await expect(link).toBeVisible();
  return (await link.getAttribute('href'))!.split('?')[0];
}

// Small Android phones are 360 px wide
test.use({
  viewport: { width: 360, height: 780 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});

test('visitor: start page, search, bazaar pages, catalog and an item', async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  await page.goto('/');
  await check(page, testInfo, 'start');

  await page.goto('/bazaars?q=24582');
  await expect(page.getByRole('link', { name: LONG_TITLE }).first()).toBeVisible();
  await check(page, testInfo, 'search');

  for (const [name, title] of [
    ['bazaar-long-title', LONG_TITLE],
    ['bazaar-one-word', WORD_TITLE],
  ] as const) {
    await page.goto(await publicBazaar(page, title));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await check(page, testInfo, name);
  }

  await page.goto(`${await publicBazaar(page, WORD_TITLE)}/products`);
  const item = page.getByRole('link', { name: /Holzeisenbahn/ }).first();
  await expect(item).toBeVisible();
  await check(page, testInfo, 'catalog');

  await item.click();
  await page.waitForURL(/\/products\/view\//);
  await check(page, testInfo, 'item');
});

test('seller: overview, search, items, sales', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  await signIn(page, SELLER, 'participant');
  await check(page, testInfo, 'seller-overview');

  await page.goto('/browse-events?q=24582');
  await expect(page.getByRole('link', { name: LONG_TITLE }).first()).toBeVisible();
  await check(page, testInfo, 'seller-search');

  await page.goto('/my-products');
  await expect(page.getByText(/Holzeisenbahn/).first()).toBeVisible();
  await check(page, testInfo, 'seller-items');

  await page.goto('/my-sales');
  await check(page, testInfo, 'seller-sales');

  await page.goto('/my-bazaars');
  const bazaar = page.getByRole('main').getByRole('link', { name: WORD_TITLE }).first();
  await expect(bazaar).toBeVisible();
  await check(page, testInfo, 'seller-bazaars');
  await bazaar.click();
  await page.waitForURL(/\/my-bazaars\/./);
  await check(page, testInfo, 'seller-mailbox');
  await page.goto(`${page.url()}?view=settings`);
  await check(page, testInfo, 'seller-bazaar-settings');

  await page.goto('/account');
  await check(page, testInfo, 'seller-account');
});

/** Opens a bazaar from the overview of the organizer; returns its path. */
async function openBazaar(page: Page, title: string | RegExp) {
  // The chosen bazaar is a link, the others are a row with "Verwalten"
  await page.goto('/my-events');
  const link = page.getByRole('link', { name: title });
  const row = page.getByRole('listitem').filter({ hasText: title });
  await expect(link.or(row).first()).toBeVisible();
  if (await link.count()) await link.first().click();
  else await row.getByRole('button', { name: 'Verwalten' }).click();
  await page.waitForURL(/\/events\/view\/[^/]+$/);
  return new URL(page.url()).pathname;
}

test('organizer: bazaars and every page of both', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  await signIn(page, ORGANIZER, 'organizer');
  await page.goto('/my-events');
  await expect(page.getByText(LONG_TITLE).first()).toBeVisible();
  await check(page, testInfo, 'organizer-bazaars');

  for (const [name, title] of [
    ['upcoming', LONG_TITLE],
    ['running', WORD_TITLE],
  ] as const) {
    const bazaar = await openBazaar(page, title);
    for (const tab of [
      '',
      '/sellers',
      '/volunteers',
      '/products',
      '/intake',
      '/settle',
      '/live',
      '/checkout',
      '/cash',
      '/transfers',
      '/receipts',
      '/promo',
      '/settings',
    ]) {
      await page.goto(`${bazaar}${tab}`);
      await page.waitForLoadState('networkidle');
      await check(page, testInfo, `organizer-${name}${tab.replace('/', '-') || '-overview'}`);
    }
    // Every seller has a page of their own; nobody sells at the coming one yet
    if (name === 'upcoming') continue;
    await page.goto(`${bazaar}/sellers`);
    await page.locator('[data-seller-trigger]').filter({ visible: true }).last().click();
    await expect(page.getByRole('navigation', { name: 'Du bist hier' })).toBeVisible();
    const seller = page.url().split('/').pop();
    for (const view of ['intake', 'settle', 'sellers']) {
      await page.goto(`${bazaar}/${view}/${seller}`);
      await page.waitForLoadState('networkidle');
      await check(page, testInfo, `organizer-${name}-seller-${view}`);
    }
  }
});

test('organizer: a long name does not widen the window of a shift', async ({ page }, testInfo) => {
  await signIn(page, ORGANIZER, 'organizer');
  await page.goto(`${await openBazaar(page, WORD_TITLE)}/volunteers`);
  await page.getByRole('button', { name: 'Helferplan erstellen' }).click();
  // Until it is saved, the preview of the plan has an "Aufbau" of its own
  await expect(page.getByRole('region', { name: 'Belegung' })).toBeVisible();
  await page.getByRole('button', { name: /Aufbau/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('barth');
  await expect(dialog.getByRole('button', { name: /^Bartholomäus-/ })).toBeVisible();
  for (const [name, width] of [
    ['phone', 360],
    ['laptop', 1280],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    for (const theme of ['light', 'dark'] as const) {
      // Without a reload, which would close the window
      await page.evaluate(
        (dark) => document.documentElement.classList.toggle('dark', dark),
        theme === 'dark'
      );
      const path = testInfo.outputPath(`shift-${name}-${theme}.png`);
      await page.screenshot({ path, animations: 'disabled' });
      await testInfo.attach(`shift-${name}-${theme}`, { path, contentType: 'image/png' });
    }
    const wider = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(wider, `sideways scrolling on a ${name}`).toBeLessThanOrEqual(0);
  }
});

test.describe('on a laptop', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test('visitor: start page, search and a bazaar page', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    await page.goto('/');
    await check(page, testInfo, 'laptop-start');

    await page.goto('/bazaars?q=24582');
    await expect(page.getByRole('link', { name: LONG_TITLE }).first()).toBeVisible();
    await check(page, testInfo, 'laptop-search');

    await page.goto(await publicBazaar(page, LONG_TITLE));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await check(page, testInfo, 'laptop-bazaar');
  });
});
