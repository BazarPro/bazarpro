import {
  test,
  expect,
  snap,
  login,
  bazaarPath,
  eventId,
  selectTab,
  USERS,
  BIKE_MARKET,
  SHOWCASE,
} from './fixtures';

/**
 * The least commission per sold item (#362), wherever the commission shows: conditions,
 * registration, wizard, cash desk of a direct sale, settlement and the seller's sales. The
 * bazaars come from min-commission.sql. Nothing is saved.
 */

test('conditions with a least commission', async ({ page }) => {
  await page.goto(`/public-events/${eventId(SHOWCASE)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await snap(page, 'fees-bazaar');

  // The dialog has the worked example
  await login(page, USERS.seller);
  await page.goto(`/public-events/${eventId(SHOWCASE)}`);
  await page.getByRole('button', { name: 'Als Verkäufer anmelden' }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await snap(page, 'fees-register-dialog', { viewport: true });
});

test('settlement with a least commission', async ({ page }) => {
  await login(page, USERS.showcaseOrganizer, 'organizer');
  const bazaar = await bazaarPath(page, SHOWCASE);
  await page.goto(`${bazaar}/settings`);
  await selectTab(page, 'Gebühren', { exact: true });
  await snap(page, 'fees-settings-locked');

  await page.goto(`${bazaar}/sellers`);
  await page.getByText('Hanna Händler').filter({ visible: true }).first().click();
  await page.getByRole('link', { name: 'Abrechnung öffnen' }).click();
  await expect(page).toHaveURL(/vendor=/);
  await page.getByRole('tab', { name: /Abrechn|Auszahl/ }).click();
  await expect(page.getByText(/^Provision \(/)).toBeVisible();
  await snap(page, 'fees-settlement');
});

test('sales with a least commission', async ({ page }) => {
  await login(page, USERS.dealer);
  await page.goto('/my-sales');
  await expect(page.getByText('Fahrradklingel Messing')).toBeVisible();
  await snap(page, 'fees-sales');
});

test('cash desk of a direct sale with a least commission', async ({ page, isPhone }) => {
  await login(page, USERS.bikeOrganizer, 'organizer');
  const bazaar = await bazaarPath(page, BIKE_MARKET);
  for (let i = 0; i < 2; i++) {
    await page.goto(`${bazaar}/products`);
    await selectTab(page, /^Angenommen/);
    await page.getByRole('button', { name: 'Zur Kasse' }).nth(i).click();
    await page.waitForURL(/\/checkout$/);
  }
  await expect(page.getByTestId('checkout-commission')).toHaveCount(2);
  // The item scanned first stands below the newest one
  const line = page.getByTestId('checkout-line').filter({ hasText: 'Marke: Rose' });
  // Agreed on 20 €: 20 % would be 4 €
  await line.getByRole('combobox').selectOption('negotiated');
  await line.getByRole('textbox', { name: /reis/ }).fill('20');
  await snap(page, 'fees-checkout-direct', { viewport: isPhone });
  const collect = page.getByRole('button', { name: 'Kassieren', exact: true });
  const received = page.locator('#checkout-money-received');
  if (isPhone) {
    await line.getByRole('button', { name: /Details/ }).click();
    await expect(page.getByText('Marke: Rose')).toBeVisible();
    await page.getByRole('button', { name: 'Weniger' }).click();
    await expect(page.getByText('Marke: Rose')).toBeHidden();
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 640 });
      await expect(collect).toBeInViewport({ ratio: 1 });
      if (width !== 390) await snap(page, 'fees-cart-' + width, { viewport: true });
      await collect.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(received).toBeInViewport();
      await expect(page.getByRole('button', { name: 'Verkauf abschließen' })).toBeInViewport({
        ratio: 1,
      });
      await page.getByRole('button', { name: 'Passend' }).click();
      await expect(page.locator('#checkout-given')).toHaveValue('23,00');
      await expect(received).not.toBeChecked();
      await snap(page, 'fees-payment-' + width, { viewport: true });
      await page.getByRole('radio', { name: 'Karte' }).click();
      await expect(page.locator('#checkout-given')).toBeHidden();
      await expect(received).toHaveAccessibleName('23,00 € mit Karte bezahlt');
      const finish = page.getByRole('button', { name: 'Verkauf abschließen' });
      await expect(finish).toBeDisabled();
      await snap(page, 'fees-card-' + width, { viewport: true });
      await received.click();
      await expect(finish).toBeEnabled();
      await expect(finish).toHaveAttribute('aria-current', 'step');
      if (width === 390) await snap(page, 'fees-card-confirmed', { viewport: true });
      await page.getByRole('radio', { name: 'Bar' }).click();
      await expect(received).not.toBeChecked();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
    }
  } else {
    // Same total, different commission. A previous confirmation must stay invalid.
    const other = page.getByTestId('checkout-line').filter({ hasNotText: 'Marke: Rose' });
    const price = (item: typeof line) => item.getByRole('textbox', { name: 'Vereinbarter Preis' });
    await other.getByRole('combobox').selectOption('negotiated');
    await price(other).fill('40');
    await expect(received).toHaveAccessibleName(/13,00 €/);
    await received.click();
    await price(line).fill('30');
    await price(other).fill('30');
    await expect(received).toHaveAccessibleName(/12,00 €/);
    await expect(received).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Verkauf abschließen' })).toBeDisabled();
  }
});

test('wizard: fees', async ({ page }) => {
  await login(page, USERS.organizer, 'organizer');
  await page.goto('/events/new');
  await page.getByRole('button', { name: 'Ohne Vorlage weiter' }).click();
  await page.getByLabel('Titel des Basars *').fill('Spieleflohmarkt');
  await page.locator('#startDay').fill('2027-06-12');
  await page.locator('#startTime').fill('10:00');
  await page.locator('#endTime').fill('15:00');
  await page.getByLabel('Veranstaltungsort *').fill('Gemeindehaus');
  const next = page.getByRole('button', { name: 'Weiter', exact: true });
  await next.click();
  await expect(page.getByRole('heading', { name: 'Artikel und Verkauf' })).toBeVisible();
  await snap(page, 'wizard-items');
  // What few bazaars need is folded
  await page.getByRole('button', { name: /^Mehr zum Verkauf/ }).click();
  await page.getByRole('button', { name: /^Mehr zu den Artikeln/ }).click();
  await snap(page, 'wizard-items-more');
  await next.click();
  await expect(page.getByRole('heading', { name: 'Gebühren und Anmeldung' })).toBeVisible();
  await page.locator('#commission').fill('10');
  const least = page.locator('#minCommission');
  if (await least.count()) await least.fill('0.5');
  await snap(page, 'fees-wizard');

  // The first "Erweitert" is that of the fees
  await page
    .getByRole('button', { name: /^Erweitert/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Gebührengruppe hinzufügen' }).click();
  await page.getByLabel('Name der Gruppe').fill('Vereinsmitglieder');
  await page
    .getByLabel(/^Provision/)
    .last()
    .fill('5');
  const groupLeast = page.getByLabel(/^Mindestprovision/);
  if ((await groupLeast.count()) > 1) await groupLeast.last().fill('0.2');
  await snap(page, 'fees-wizard-group');
});

test('card payment with a paired Solo', async ({ page, isPhone }) => {
  // A simulated reader, no terminal or payment needed.
  await page.route('**/api/query/sumup.getConnection', (route) =>
    route.fulfill({ json: { value: { oauth: true, connected: true, mine: true }, topics: [] } })
  );
  await page.route('**/api/sumup/readers', (route) =>
    route.fulfill({
      json: {
        readers: [{ id: 'solo', name: 'Kasse 1', status: 'paired', online: true }],
        mayPair: true,
      },
    })
  );
  await login(page, USERS.bikeOrganizer, 'organizer');
  const bazaar = await bazaarPath(page, BIKE_MARKET);
  await page.goto(bazaar + '/products');
  await selectTab(page, /^Angenommen/);
  await page.getByRole('button', { name: 'Zur Kasse' }).first().click();
  await page.waitForURL(/\/checkout$/);
  if (isPhone) await page.getByRole('button', { name: 'Kassieren', exact: true }).click();
  await page.getByRole('radio', { name: 'Karte' }).click();
  const charge = page.getByRole('button', { name: 'Mit Karte kassieren' });
  await expect(charge).toBeEnabled();
  await expect(page.locator('#checkout-money-received')).toBeHidden();
  await snap(page, 'fees-card-solo', { viewport: true });
});
