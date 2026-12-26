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
  answerWith,
} from './fixtures';
import { VISUAL_NOW } from './clock';

/**
 * What visitors see in the app without an account: the start pages of instances without a
 * marketing site, the bazaar search, the pages of bazaars in every state, their catalog
 * and an item. The marketing pages are a site of their own (site.visual.ts).
 */

const PAGES = [
  ['contact', '/contact'],
  ['privacy', '/privacy'],
  ['terms', '/terms'],
  ['imprint', '/imprint'],
  ['not-found', '/gibt-es-nicht'],
  ['invite-invalid', '/invite/ungueltiger-link'],
  ['volunteer-link-invalid', '/volunteer/ungueltiger-link'],
  ['unsubscribe-without-link', '/benachrichtigungen/abbestellen'],
] as const;

for (const [name, path] of PAGES) {
  test(`page ${name}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('main, h1').first()).toBeVisible();
    await snap(page, `public-${name}`);
  });
}

test('helping without an account', async ({ page }) => {
  const at = (day: number, hour: number) => VISUAL_NOW + day * 86_400_000 + (hour - 11) * 3_600_000;
  const task = { supplies: false, free: 3, variants: {} };
  const tasks = [
    { ...task, id: 'a', title: 'Aufbau und Tische stellen', starts: at(6, 17), ends: at(6, 19) },
    { ...task, id: 'b', title: 'Annahme', starts: at(6, 18), ends: at(6, 20) },
    { ...task, id: 'c', title: 'Kasse', starts: at(7, 9), ends: at(7, 12), free: 0 },
    {
      ...task,
      id: 'd',
      title: 'Kuchen fürs Buffet',
      starts: at(7, 9),
      ends: at(7, 14),
      supplies: true,
      variants: { Apfelkuchen: 1, Marmorkuchen: 2 },
    },
  ];
  const event = {
    title: 'Kinderbasar im Gemeindehaus',
    place: 'Gemeindehaus, Kirchplatz 3, 89077 Ulm',
    startDate: at(7, 9),
    endDate: at(7, 14),
  };
  await answerWith(page, 'volunteerGuests.getByLink', { event, open: true, tasks });
  await page.goto('/volunteer/beispiel');
  await page.getByRole('checkbox', { name: /^Aufbau/ }).click();
  await page.getByRole('checkbox', { name: /Kuchen/ }).click();
  await snap(page, 'public-volunteer-link');

  const mine = { event, contact: 'basar@example.org', name: 'Eva Beispiel', link: 'beispiel' };
  const [setup, intake, , cake] = tasks;
  await answerWith(page, 'volunteerGuests.getMine', {
    ...mine,
    email: 'eva@example.org',
    wishes: [
      { ...setup, variant: null, possible: true },
      { ...cake, variant: 'Marmorkuchen', possible: false },
    ],
    entries: [
      {
        ...intake,
        instructions: 'Treffpunkt am Hintereingang, bitte feste Schuhe anziehen.',
        variant: null,
        confirmed: false,
      },
    ],
  });
  await page.goto('/volunteer/confirm/beispiel');
  await expect(page.getByRole('button', { name: 'Ja, ich helfe mit' })).toBeVisible();
  await snap(page, 'public-volunteer-confirm');
});

test('start page of the demo', async ({ page }) => {
  await answerWith(page, 'featureFlags.get', { is_demo_mode: true });
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Demo starten' })).toBeVisible();
  await snap(page, 'public-start-demo');

  await page.getByRole('link', { name: 'Demo starten' }).click();
  await expect(page.getByTestId('button-login-submit')).toBeVisible();
  await snap(page, 'public-start-demo-login');
});

test('start page of a review app', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Mehr über BazarPro' })).toBeVisible();
  await snap(page, 'public-start-platform');
});

test('start page of a self-hosted instance', async ({ page }) => {
  // What the web server writes into the page with BAZARPRO_MODE=single
  await page.addInitScript(() => (window.__BAZARPRO_CONFIG__ = { mode: 'single' }));
  const name = 'Kinderbasar Musterstadt e. V.';
  await answerWith(page, 'instance.getConfig', { mode: 'single', brand: name, name });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.locator('[data-landing-event-card]').first()).toBeVisible();
  await snap(page, 'public-start-self-hosted');
});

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
  await page.goto('/contact');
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

test('bazaar search: the map', async ({ page }) => {
  await page.goto('/bazaars?q=Ulm&km=100&view=map');
  await expect(page.getByRole('group', { name: /^Karte der gefundenen Basare/ })).toBeVisible();
  // The point of the place searched for pulses a few times
  await page.waitForLoadState('networkidle');
  await snap(page, 'public-search-map');
  // A marker of several bazaars first goes closer to them
  const marker = page.locator('[aria-pressed="false"].absolute:not([aria-hidden])').first();
  await expect(async () => {
    await marker.click();
    await expect(page.getByRole('region', { name: 'Ausgewählte Basare' })).toBeVisible({
      timeout: 1000,
    });
  }).toPass();
  await snap(page, 'public-search-map-card');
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
