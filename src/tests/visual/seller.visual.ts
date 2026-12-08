import {
  test,
  expect,
  snap,
  openAndSnap,
  login,
  productId,
  USERS,
  KIDS_BAZAAR,
  FULL_BAZAAR,
} from './fixtures';

/**
 * The seller's side: overview, items in every state with their dialogs, the item form,
 * sales, the account and registering for a bazaar. Anna Schmidt sells at the running
 * kids' bazaar; nothing here is saved, so the four projects can run side by side.
 */

test('overview and user menu', async ({ page }) => {
  await login(page, USERS.seller);
  await page.goto('/');
  await expect(page.getByRole('link', { name: KIDS_BAZAAR }).first()).toBeVisible();
  await snap(page, 'seller-overview');

  await openAndSnap(page, page.getByTestId('header-user-menu'), 'seller-user-menu');
  // The phone's navigation at the bottom: the rest of it behind "Menü"
  await openAndSnap(page, page.getByRole('button', { name: /^Menü öffnen/ }), 'seller-menu', {
    optional: true,
  });
});

test('a new account without anything', async ({ page }) => {
  await login(page, USERS.fresh);
  await page.goto('/');
  await snap(page, 'seller-fresh-overview');
  await page.goto('/my-products');
  await snap(page, 'seller-fresh-items');
  await page.goto('/my-sales');
  await snap(page, 'seller-fresh-sales');
});

test('my items', async ({ page }) => {
  await login(page, USERS.seller);
  await page.goto('/my-products');
  await expect(page.getByRole('button', { name: 'Neuer Artikel' }).first()).toBeVisible();
  await snap(page, 'seller-items');

  await page.getByRole('button', { name: 'Filter anzeigen' }).click();
  await snap(page, 'seller-items-filters');
  await page
    .getByRole('button', { name: 'Filter anzeigen' })
    .or(page.getByRole('button', { name: 'Filter ausblenden' }))
    .first()
    .click();

  await page.getByRole('button', { name: 'Mehrfachauswahl' }).click();
  await snap(page, 'seller-items-select');
});

test('my items: dialogs', async ({ page }) => {
  await login(page, USERS.seller);
  await page.goto('/my-products');
  await expect(page.getByRole('button', { name: 'Neuer Artikel' }).first()).toBeVisible();
  for (const [name, opener] of [
    ['actions', page.getByRole('button', { name: /^Weitere Aktionen für/ }).first()],
    ['discount', page.getByRole('button', { name: 'Rabatt' }).first()],
    ['qr-code', page.getByRole('button', { name: 'QR-Code' }).first()],
    ['print-labels', page.getByRole('button', { name: 'Drucken' }).first()],
  ] as const) {
    // The phone's list has no discount button
    await openAndSnap(page, opener, `seller-items-${name}`, { optional: true });
  }
});

test('item form', async ({ page }) => {
  await login(page, USERS.seller);
  await page.goto('/products/new');
  await expect(page.getByRole('button', { name: 'Artikel erstellen' })).toBeVisible();
  await snap(page, 'seller-item-new');

  await page.getByRole('button', { name: 'Artikel erstellen' }).click();
  await snap(page, 'seller-item-new-errors');

  await openAndSnap(page, page.locator('#categoryId'), 'seller-item-new-categories');

  // An item that is listed already
  await page.goto(`/products/edit/${productId('Hallenschuhe Gr. 33', KIDS_BAZAAR)}`);
  await page.waitForLoadState('networkidle');
  await snap(page, 'seller-item-edit');
});

test('my item, seen by its seller', async ({ page }) => {
  await login(page, USERS.seller);
  await page.goto(`/products/view/${productId('Hallenschuhe Gr. 33', KIDS_BAZAAR)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await snap(page, 'seller-item-public-own');
});

test('sales', async ({ page }) => {
  await login(page, USERS.seller);
  await page.goto('/my-sales');
  await page.waitForLoadState('networkidle');
  await snap(page, 'seller-sales');
});

test('account', async ({ page }) => {
  await login(page, USERS.seller);
  await page.goto('/account');
  await expect(page.getByRole('button', { name: 'Profil aktualisieren' })).toBeVisible();
  await snap(page, 'seller-account');

  await page.getByRole('button', { name: 'Ausweis anzeigen' }).click();
  await snap(page, 'seller-account-id');

  await openAndSnap(
    page,
    page.getByRole('button', { name: 'Konto löschen' }),
    'seller-account-delete'
  );
});

test('find a bazaar and register', async ({ page }) => {
  await login(page, USERS.seller);
  await page.goto('/browse-events');
  await expect(page.getByRole('link', { name: FULL_BAZAAR }).first()).toBeVisible();
  await snap(page, 'seller-browse');

  // Registering opens the dialog with the conditions; nothing is sent
  await openAndSnap(
    page,
    page.getByRole('button', { name: 'Anmelden', exact: true }).first(),
    'seller-register-dialog'
  );

  await page.getByRole('link', { name: FULL_BAZAAR }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await snap(page, 'seller-bazaar-full');
});

test('register with a profile that is missing data', async ({ page }) => {
  // Name only: the dialog asks for the phone (the address would follow once it is saved;
  // its fields are on the account page); nothing is sent
  await login(page, USERS.fresh);
  await page.goto('/browse-events');
  await expect(page.getByRole('link', { name: FULL_BAZAAR }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Anmelden', exact: true }).first().click();
  await expect(page.getByTestId('join-event-form')).toBeVisible();
  await snap(page, 'seller-register-profile', { viewport: true });
});
