import {
  test,
  expect,
  snap,
  openAndSnap,
  login,
  productId,
  eventId,
  answerWith,
  USERS,
  KIDS_BAZAAR,
  FULL_BAZAAR,
} from './fixtures';
import { VISUAL_NOW } from './clock';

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

test('the mailbox of the bazaars', async ({ page }) => {
  const messages = [
    {
      _id: 'm2',
      subject: 'Abholung bis 16 Uhr',
      body: 'Bitte holt eure übrigen Sachen pünktlich ab, danach wird die Halle geputzt.',
      important: false,
      createdAt: VISUAL_NOW,
    },
    {
      _id: 'm1',
      subject: 'Parkplatz gesperrt',
      body: 'Der Parkplatz an der Kita ist heute gesperrt. Parkt bitte am Bahnhof.',
      important: true,
      createdAt: VISUAL_NOW - 86_400_000,
    },
  ];
  await page.route('**/api/query/broadcasts.listEventBroadcasts', (route) =>
    route.fulfill({ json: { value: messages, topics: [] } })
  );
  await answerWith(page, 'sellerNotes.getMine', {
    text: 'Bitte die blaue Box mitnehmen.',
    updatedAt: VISUAL_NOW - 3_600_000,
  });
  await login(page, USERS.seller);
  await page.goto('/my-bazaars');
  await expect(page.getByRole('link', { name: new RegExp(KIDS_BAZAAR) }).first()).toBeVisible();
  await snap(page, 'seller-bazaars');
  await page.getByRole('link', { name: /Hofflohmarkt.*5 verkauft/ }).click();
  await expect(page.getByRole('link', { name: /Artikel(n)? verkauft/ })).toBeVisible();
  await snap(page, 'seller-mailbox-sold');
  await page.goto(`/my-bazaars/${eventId(KIDS_BAZAAR)}`);
  await expect(page.getByText('Parkplatz gesperrt')).toBeVisible();
  await snap(page, 'seller-mailbox');
  await page.getByRole('tab', { name: /^Deine Angaben/ }).click();
  await snap(page, 'seller-mailbox-settings');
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
  // Both layouts have it, and it comes with the items: before that the optional pictures were skipped
  const actions = page.getByRole('button', { name: /^Weitere Aktionen für/ });
  await expect(actions.filter({ visible: true }).first()).toBeVisible();
  for (const [name, opener] of [
    ['actions', actions],
    ['discount', page.getByRole('button', { name: 'Rabatt' }).first()],
    ['qr-code', page.getByRole('button', { name: 'QR-Code' }).first()],
    ['print-labels', page.getByRole('button', { name: 'Drucken' }).first()],
  ] as const) {
    // The phone's list has no discount button
    await openAndSnap(page, opener, `seller-items-${name}`, { optional: true });
  }
  await page.getByRole('button', { name: 'Drucken', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Artikel-Etiketten' }).click();
  await expect(page.getByTestId('print-preview').locator('svg')).toBeVisible();
  await snap(page, 'seller-items-labels', { viewport: true });
});

test('my items: import from a table', async ({ page, isPhone }) => {
  await login(page, USERS.seller);
  await page.goto('/my-products');
  if (isPhone) {
    await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click();
    await snap(page, 'seller-items-menu', { viewport: true });
    await page.getByRole('menuitem', { name: 'Aus Tabelle importieren' }).click();
  } else await page.getByRole('button', { name: 'Aus Tabelle importieren' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Noch keine Tabelle?')).toBeVisible();
  await snap(page, 'seller-items-import');

  await dialog.locator('input[type=file]').setInputFiles({
    name: 'artikel.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'Titel;Preis;Größe;Kategorie;Zustand',
        'Winterjacke blau;12,50;98;Kinderkleidung;Sehr gut',
        'Holzpuzzle Tiere;4;;Spiele & Puzzles;Gut',
        'Matschhose;viel;104;Kinderkleidung;Gut',
      ].join('\n')
    ),
  });
  const submit = dialog.getByRole('button', { name: /Artikel importieren$/ });
  await expect(submit).toBeVisible();
  await snap(page, 'seller-items-import-columns');
  await submit.scrollIntoViewIfNeeded();
  await snap(page, 'seller-items-import-preview');
});

test('item form', async ({ page }) => {
  await login(page, USERS.seller);
  await page.goto('/products/new');
  await expect(page.getByRole('button', { name: 'Speichern', exact: true })).toBeVisible();
  await snap(page, 'seller-item-new');

  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.locator('#price')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#price')).toHaveAccessibleDescription(/Preis/);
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
  await expect(page.getByTestId('form-saved').first()).toBeVisible();
  await snap(page, 'seller-account');

  await page.getByRole('button', { name: 'Ausweis anzeigen' }).click();
  // How long the code is valid counts down
  await snap(page, 'seller-account-id', { mask: [page.getByText(/^Gültig für/).locator('../..')] });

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
  await openAndSnap(
    page,
    page.getByRole('button', { name: 'Benachrichtigen' }),
    'seller-browse-alert'
  );

  // Registering opens the dialog with the conditions; nothing is sent
  await openAndSnap(
    page,
    page.getByRole('button', { name: 'Als Verkäufer anmelden' }).first(),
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
  await page.getByRole('button', { name: 'Als Verkäufer anmelden' }).first().click();
  await expect(page.getByTestId('join-event-form')).toBeVisible();
  await snap(page, 'seller-register-profile', { viewport: true });
});

test('registered for a bazaar with a very long name', async ({ page }) => {
  // A name without a space must not widen the dialogs past the screen. Joining is
  // answered here, so nothing is saved
  const longName = 'Kinderkleidungsundspielzeugsecondhandbasarderelterninitiative';
  await page.route('**/api/query/events.get', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { value: { title: string }[] };
    for (const event of body.value) event.title = longName;
    await route.fulfill({ response, json: body });
  });
  await page.route('**/api/mutation/eventSeller.joinEvent', (route) =>
    route.fulfill({ json: { value: null, topics: [] } })
  );
  await login(page, USERS.seller);
  await page.goto('/browse-events');
  await page.waitForLoadState('networkidle');
  const dialog = page.getByRole('dialog');
  // Under load the first click may land before the page listens
  await expect(async () => {
    await page.getByRole('button', { name: 'Als Verkäufer anmelden' }).first().click();
    await expect(dialog.getByText(longName).first()).toBeVisible({ timeout: 3_000 });
  }).toPass();
  await snap(page, 'seller-register-dialog-long-name', { viewport: true });

  const privateSeller = dialog.locator('#join-private-seller');
  if (await privateSeller.isVisible()) await privateSeller.click();
  await dialog.getByRole('button', { name: 'Anmelden bestätigen' }).click();
  await expect(page.getByRole('heading', { name: 'Anmeldung erfolgreich!' })).toBeVisible();
  await snap(page, 'seller-registered', { viewport: true });
});
