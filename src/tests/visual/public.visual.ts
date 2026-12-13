import {
  test,
  expect,
  snap,
  openAndSnap,
  eventId,
  productId,
  publicBazaarPath,
  KIDS_BAZAAR,
  SKI_BAZAAR,
  YARD_SALE,
  BIKE_MARKET,
} from './fixtures';

/**
 * What visitors see without an account: the marketing pages, the bazaar search, the pages
 * of bazaars in every state, their catalog and an item.
 */

const MARKETING = [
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
  ['contact', '/contact'],
  ['privacy', '/privacy'],
  ['terms', '/terms'],
  ['imprint', '/imprint'],
  ['not-found', '/gibt-es-nicht'],
  ['invite-invalid', '/invite/ungueltiger-link'],
  ['unsubscribe-without-link', '/benachrichtigungen/abbestellen'],
] as const;

for (const [name, path] of MARKETING) {
  test(`page ${name}`, async ({ page }) => {
    // Screenshot animation controls do not stop the demo's JavaScript timer.
    if (path === '/' || path === '/en') await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    await expect(page.locator('main, h1').first()).toBeVisible();
    await snap(page, `public-${name}`);
  });
}

test('large text on a narrow phone', async ({ page, isPhone }) => {
  test.skip(!isPhone);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/bazaars');
  await expect(page.getByTestId('header-button-login')).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '21px';
  });
  const wordmark = page.locator('header .font-display').first();
  await expect(wordmark).toHaveText('BazarPro');
  await expect(wordmark).toHaveCSS('position', 'absolute');
  const footer = page.locator('footer .grid').first();
  await expect(footer).toHaveCSS('grid-template-columns', /^\d+(?:\.\d+)?px$/);
});

test('header menu', async ({ page }) => {
  await page.goto('/features');
  await openAndSnap(
    page,
    page.getByRole('button', { name: 'Darstellung und Sprache' }),
    'public-menu-appearance'
  );
});

test('contact form filled in', async ({ page }) => {
  await page.goto('/contact');
  await page.getByPlaceholder('Dein Name').fill('Erika Muster');
  await page.getByPlaceholder('deine@email.de').fill('erika@example.org');
  await page.getByPlaceholder('Wie können wir dir helfen?').fill('Wann ist der nächste Basar?');
  await page.getByRole('checkbox').check();
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await snap(page, 'public-contact-filled');
});

test('bazaar search', async ({ page }) => {
  await page.goto('/bazaars');
  await expect(page.getByRole('link', { name: KIDS_BAZAAR }).first()).toBeVisible();
  await snap(page, 'public-search');

  await page.goto('/bazaars?q=Ulm');
  await expect(page.getByRole('link', { name: BIKE_MARKET }).first()).toBeVisible();
  await snap(page, 'public-search-ulm');

  await page.getByRole('button', { name: 'Mehr Filter' }).click();
  await snap(page, 'public-search-filters');

  await page.goto('/bazaars?q=Zzyzx');
  await page.waitForLoadState('networkidle');
  await snap(page, 'public-search-nothing-found');
});

const BAZAARS = [
  ['running', KIDS_BAZAAR],
  ['upcoming', SKI_BAZAAR],
  ['bike-market', BIKE_MARKET],
  ['ended', YARD_SALE],
  // Registration opens later (backend/src/demo/extended/edge.rs)
  [
    'registration-later',
    'Großer Kinderkleider-, Spielzeug- und Fahrradbasar der Feuerwehr Wattenbek e. V.',
  ],
] as const;

for (const [name, title] of BAZAARS) {
  test(`bazaar page ${name}`, async ({ page }) => {
    // Bazaars that are over are not in the search any more
    await page.goto(`/public-events/${eventId(title)}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await snap(page, `public-bazaar-${name}`);
  });
}

test('bazaar page: dialogs', async ({ page }) => {
  await page.goto(await publicBazaarPath(page, KIDS_BAZAAR));
  await page.getByRole('button', { name: /Alle Bedingungen anzeigen/ }).click();
  await snap(page, 'public-bazaar-conditions');

  await openAndSnap(
    page,
    page.getByRole('button', { name: 'Basar melden' }),
    'public-bazaar-report'
  );

  // Without an account, registering as a seller asks to log in first
  await page.getByRole('button', { name: 'Als Verkäufer anmelden' }).first().click();
  await page.waitForLoadState('networkidle');
  await snap(page, 'public-bazaar-register-as-visitor', { viewport: true });
});

test('catalog and items', async ({ page }) => {
  const bazaar = await publicBazaarPath(page, KIDS_BAZAAR);
  await page.goto(`${bazaar}/products`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await snap(page, 'public-catalog');

  await page.getByRole('button', { name: 'Filter anzeigen' }).click();
  await snap(page, 'public-catalog-filters');

  // An item at its full price, one with a discount
  await page.goto(`/products/view/${productId('Holzeisenbahn mit Bahnhof', KIDS_BAZAAR)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await snap(page, 'public-item');

  await page.goto(`/products/view/${productId('Hallenschuhe Gr. 33', KIDS_BAZAAR)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await snap(page, 'public-item-discount');
});

test('item that does not exist', async ({ page }) => {
  await page.goto('/products/view/00000000-0000-4000-8000-000000000000');
  await page.waitForLoadState('networkidle');
  await snap(page, 'public-item-missing');
});

/*
 * The colour schemes an admin can choose (src/lib/colorTheme.ts): each swaps the action
 * colour of buttons, links and focus rings, in the light and the dark theme.
 */
for (const scheme of ['petrol', 'green', 'violet', 'orange', 'red'] as const) {
  test(`colour scheme ${scheme}`, async ({ page }) => {
    await page.goto('/contact');
    await page.waitForLoadState('networkidle');
    await page.evaluate((brand) => (document.documentElement.dataset.brand = brand), scheme);
    await page.getByPlaceholder('Dein Name').focus();
    await snap(page, `public-scheme-${scheme}`, { viewport: true });
  });
}
