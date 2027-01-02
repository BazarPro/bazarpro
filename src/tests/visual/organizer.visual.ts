import type { Page } from '@playwright/test';
import {
  test,
  expect,
  snap,
  openAndSnap,
  openSellerMessage,
  selectTab,
  login,
  bazaarPath,
  productId,
  USERS,
  KIDS_BAZAAR,
  SKI_BAZAAR,
  YARD_SALE,
  BOOK_SALE,
  PENDING_BAZAAR,
  REJECTED_BAZAAR,
  answerWith,
} from './fixtures';
import { VISUAL_BROWSER_NOW, VISUAL_NOW } from './clock';

/**
 * The organizer's side: every page of the running kids' bazaar with its tabs and dialogs,
 * bazaars in the other states (upcoming, ended, waiting for approval, rejected), creating
 * a new bazaar and the helper at the cash desk. Nothing is saved: dialogs are opened and
 * closed, the cart of the cash desk lives in the browser only.
 */

async function kidsBazaar(page: Page) {
  await login(page, USERS.organizer, 'organizer');
  return bazaarPath(page, KIDS_BAZAAR);
}

test('overview and bazaars', async ({ page }) => {
  const bazaar = await kidsBazaar(page);
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await snap(page, 'organizer-home');

  await page.goto('/my-events');
  await snap(page, 'organizer-bazaars');

  await page.goto(bazaar);
  await expect(page.getByTestId('overview-band')).toContainText(KIDS_BAZAAR);
  await snap(page, 'organizer-overview');

  await page.goto(`${bazaar}/live`);
  await expect(page.getByTestId('live-revenue')).toContainText('€');
  await snap(page, 'organizer-live');
});

test('several cash registers', async ({ page }) => {
  const bazaar = await kidsBazaar(page);
  const id = (digit: number) => `00000000-0000-4000-8000-00000000000${digit}`;
  const register = (digit: number, name: string, cash: number, more: object) => ({
    _id: id(digit),
    name,
    openingFloat: 100,
    cash,
    card: 0,
    fees: 0,
    paidOut: 0,
    purchases: 4,
    expected: 100 + cash,
    shifts: [],
    ...more,
  });
  await answerWith(page, 'cashRegisters.getSummary', {
    registers: [
      register(1, 'Kasse 1', 212.4, {
        shifts: [
          {
            name: 'Sabine Krause',
            startedAt: VISUAL_NOW - 3_600_000,
            taken: 212.4,
            purchases: 4,
          },
        ],
      }),
      register(2, 'Kasse 2', 84.5, {
        counted: { amount: 183, expected: 184.5, at: VISUAL_NOW, by: 'Jonas Weber' },
      }),
    ],
    totalFloat: 200,
    totalExpected: 496.9,
  });
  await page.goto(`${bazaar}/cash`);
  await expect(page.getByText('Kasse 2').first()).toBeVisible();
  await snap(page, 'organizer-registers');
  await page.getByRole('button', { name: 'Zählen' }).first().click();
  await page.getByLabel('50 €', { exact: true }).fill('4');
  await page.getByLabel('5 €', { exact: true }).fill('3');
  await snap(page, 'organizer-registers-count', { viewport: true });
});

test('the desks for taking in and settling', async ({ page }) => {
  const bazaar = await kidsBazaar(page);
  for (const [name, path] of [
    ['intake', 'intake'],
    ['settle', 'settle'],
  ] as const) {
    await page.goto(`${bazaar}/${path}`);
    await expect(page.getByTestId(`${name}-band`)).toBeVisible();
    await snap(page, `organizer-${name}`);
  }
  await page.getByRole('textbox', { name: 'Name oder Nummer' }).fill('Clara');
  await expect(page.getByRole('link', { name: /Clara Wagner/ })).toBeVisible();
  await snap(page, 'organizer-settle-search');
});

test('switch bazaar', async ({ page, isPhone }) => {
  await kidsBazaar(page);
  if (isPhone) {
    await page.getByRole('button', { name: 'Menü öffnen' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await snap(page, 'organizer-menu', { viewport: true });
  }
  await page.getByRole('button', { name: 'Basar wechseln' }).first().click();
  await expect(page.getByRole('menu').or(page.getByRole('listbox')).first()).toBeVisible();
  await snap(page, 'organizer-switch-bazaar', { viewport: true });
});

test('volunteer planning', async ({ page }) => {
  const bazaar = await kidsBazaar(page);
  await page.goto(`${bazaar}/volunteers`);
  await expect(page.getByRole('heading', { name: 'Helfer', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Helferplan erstellen' })).toBeEnabled();
  await snap(page, 'organizer-volunteers');
});

test('volunteer plan with helpers who have no account', async ({ page }) => {
  const bazaar = await kidsBazaar(page);
  const at = (hours: number) => VISUAL_NOW + 7 * 86_400_000 + hours * 3_600_000;
  const id = (digit: number) => `00000000-0000-4000-8000-00000000000${digit}`;
  const task = {
    capacity: 4,
    taken: 0,
    counts: {},
    supplies: false,
    instructions: '',
    variants: {},
    permissions: [],
    sellers: true,
    external: true,
  };
  await answerWith(page, 'volunteers.plan', {
    tasks: [
      { ...task, id: id(1), title: 'Aufbau', starts: at(-3), ends: at(-1), taken: 2 },
      {
        ...task,
        id: id(2),
        title: 'Kasse',
        starts: at(-1),
        ends: at(2),
        capacity: 2,
        permissions: ['sale'],
        external: false,
      },
      { ...task, id: id(3), title: 'Tresor bewachen', starts: at(2), ends: at(3), sellers: false },
    ],
    entries: ['Eva Beispiel', 'Paul Muster'].map((guest, index) => ({
      id: guest,
      taskId: id(1),
      userId: null,
      guest,
      guestEmail: index ? null : 'eva@example.org',
      variant: null,
      confirmed: false,
      attended: false,
      released: false,
    })),
  });
  await answerWith(page, 'volunteerGuests.getLink', {
    token: 'beispiel',
    open: true,
    live: true,
  });
  await answerWith(page, 'broadcasts.getBroadcastPreview', { recipients: 1, withoutAddress: 1 });
  await page.goto(`${bazaar}/volunteers`);
  await expect(page.getByRole('button', { name: /Aufbau/ })).toBeVisible();
  await snap(page, 'organizer-volunteers-planned');
  await openAndSnap(
    page,
    page.getByRole('button', { name: 'Link für Helfer ohne Konto' }),
    'organizer-volunteers-link'
  );
  await page.getByRole('button', { name: /Tresor/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Bearbeiten' }).click();
  await expect(page.getByLabel('Aufgabe', { exact: true })).toHaveValue('Tresor bewachen');
  // The mouse rests where "Bearbeiten" was: over a tip of this dialog, which would open
  await page.mouse.move(0, 0);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await snap(page, 'organizer-volunteers-task', { viewport: true });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Aufbau/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Nachricht' }).click();
  await expect(page.getByText('1 Person bekommt die Nachricht.')).toBeVisible();
  await snap(page, 'organizer-volunteers-message', { viewport: true });
});

test('sellers', async ({ page, isPhone }) => {
  const bazaar = await kidsBazaar(page);
  await page.goto(`${bazaar}/sellers`);
  await expect(page.getByRole('tab', { name: /^Alle/ })).toBeVisible();
  await expect(page.getByTestId('registration-panel')).toContainText('Anmeldung offen');
  await snap(page, 'organizer-sellers');

  for (const [name, tab] of [
    ['intake', /^Annahme offen/],
    ['open', /^Abrechnung offen/],
    ['paid', /^Fertig/],
    ['helpers', /^Helfer/],
  ] as const) {
    await selectTab(page, tab);
    await snap(page, `organizer-sellers-${name}`);
  }
  // Only offered while there is somebody, but a link leads to it
  await page.goto(`${bazaar}/sellers?filter=withoutItems`);
  await expect(page.getByRole('tab', { name: /^Ohne Artikel/ })).toBeVisible();
  await snap(page, 'organizer-sellers-no-items');

  for (const [name, button] of [
    ['add', 'Einladen'],
    ['print', isPhone ? 'Mehr' : 'Drucken'],
  ] as const) {
    await page.goto(`${bazaar}/sellers`);
    await openAndSnap(
      page,
      page.getByRole('button', { name: button }),
      `organizer-sellers-${name}`
    );
  }
  // What is printed is shown first
  await page.goto(`${bazaar}/sellers`);
  await page.getByRole('button', { name: isPhone ? 'Mehr' : 'Drucken' }).click();
  await page.getByRole('menuitem', { name: /^Verkäuferliste/ }).click();
  await expect(page.getByTestId('print-preview').locator('svg')).toBeVisible();
  await snap(page, 'organizer-sellers-list-print', { viewport: true });

  await page.goto(`${bazaar}/sellers`);
  await openSellerMessage(page, isPhone);
  await snap(page, 'organizer-sellers-message', { viewport: true });

  // Phones fold the registration panel to its state; it opens to the rest
  if (isPhone) {
    await page.goto(`${bazaar}/sellers`);
    await page.getByRole('button', { name: /^Anmeldung offen/ }).click();
    await snap(page, 'organizer-sellers-registration');
  }
});

test('seller details', async ({ page }) => {
  const bazaar = await kidsBazaar(page);
  await page.goto(`${bazaar}/sellers`);
  await page.getByRole('link', { name: 'Clara Wagner' }).filter({ visible: true }).click();
  await expect(page.getByRole('heading', { name: 'Clara Wagner' })).toBeVisible();
  await snap(page, 'organizer-seller-details');
  const seller = page.url().split('/').pop()!.split('?')[0];
  for (const [name, view] of [
    ['intake', 'intake'],
    ['settlement', 'settle'],
  ] as const) {
    await page.goto(`${bazaar}/${view}/${seller}`);
    await expect(page.getByRole('heading', { name: /Clara Wagner/ }).first()).toBeVisible();
    await snap(page, `organizer-seller-${name}`);
  }
  await page.goto(`${bazaar}/sellers/${seller}`);

  // Written, not saved: the other tests share the bazaar
  await page.getByRole('button', { name: 'Hinweis hinzufügen' }).click();
  await page.getByRole('textbox').fill('Bitte bei der Abholung die blaue Box mitnehmen.');
  await snap(page, 'organizer-seller-details-note');
});

test('a fee group for several sellers', async ({ page }) => {
  const bazaar = await kidsBazaar(page);
  await page.goto(`${bazaar}/sellers`);
  await page.getByRole('button', { name: 'Auswählen', exact: true }).click();
  await page.getByRole('checkbox').filter({ visible: true }).nth(2).click();
  await snap(page, 'organizer-sellers-select', { viewport: true });

  await page.getByRole('button', { name: 'Alle Treffer auswählen' }).click();
  await page.getByRole('button', { name: 'Gebührengruppe zuordnen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Neue Gebührengruppe').selectOption({ index: 1 });
  await expect(dialog.getByRole('status')).toBeVisible();
  await snap(page, 'organizer-sellers-assign', { viewport: true });
});

test('regular sellers', async ({ page }) => {
  const bazaar = await kidsBazaar(page);
  await page.goto(`${bazaar}/regulars`);
  await expect(page.getByText('Noch keine Stammverkäufer')).toBeVisible();
  await snap(page, 'organizer-regulars');

  await page.getByRole('button', { name: 'Excel- oder CSV-Liste importieren' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'verkaeufer.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Nr.;Vorname;Nachname;E-Mail\n101;Anna;Bauer;anna.bauer@example.org\n102;Ben;Schulz;\n103;Carla;Hoffmann;keine-adresse'
    ),
  });
  await expect(dialog.getByRole('button', { name: '2 Personen übernehmen' })).toBeEnabled();
  await snap(page, 'organizer-regulars-import', { viewport: true });
});

test('items', async ({ page, isPhone }) => {
  const bazaar = await kidsBazaar(page);
  await page.goto(`${bazaar}/products`);
  await expect(page.getByRole('tab', { name: /^Alle/ })).toBeVisible();
  await expect(page.getByTestId('item-registration-panel')).toContainText(
    'Artikel-Anmeldung offen'
  );
  await snap(page, 'organizer-items');
  if (isPhone) {
    const toggle = page
      .getByTestId('item-registration-panel')
      .getByRole('button', { expanded: false });
    await toggle.click();
    await snap(page, 'organizer-items-registration');
    await page
      .getByTestId('item-registration-panel')
      .getByRole('button', { expanded: true })
      .click();
  }

  for (const [name, tab] of [
    ['check-in', /^Angemeldet/],
    ['on-sale', /^Angenommen/],
    ['sold', /^Verkauft/],
    ['return', /^Zurückgegeben/],
  ] as const) {
    await selectTab(page, tab);
    await snap(page, `organizer-items-${name}`);
  }

  await selectTab(page, /^Alle/);
  await openAndSnap(
    page,
    page.getByRole('button', { name: 'Weitere Aktionen' }).first(),
    'organizer-items-actions'
  );
});

test('set-up plan', async ({ page }) => {
  const bazaar = await kidsBazaar(page);
  await page.goto(`${bazaar}/products/setup`);
  await expect(page.getByRole('heading', { name: 'Aufbau planen' })).toBeVisible();
  await snap(page, 'organizer-setup-plan');
  await page.getByRole('button', { name: 'Drucken' }).first().click();
  await expect(page.getByTestId('print-preview').locator('svg')).toBeVisible();
  await snap(page, 'organizer-setup-plan-print', { viewport: true });
  await page.keyboard.press('Escape');

  await page
    .getByRole('link', { name: /Artikel ansehen/ })
    .first()
    .click();
  await expect(page.getByRole('link', { name: 'Zur Übersicht' })).toBeVisible();
  await snap(page, 'organizer-setup-plan-items');
});

test('item seen by the organizer', async ({ page }) => {
  await kidsBazaar(page);
  await page.goto(`/products/view/${productId('Holzeisenbahn mit Bahnhof', KIDS_BAZAAR)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await snap(page, 'organizer-item-public');
});

test('cash desk', async ({ page }) => {
  const bazaar = await kidsBazaar(page);
  await page.goto(`${bazaar}/checkout`);
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await snap(page, 'organizer-checkout-empty');

  // Three items in the cart, as if scanned: "Zur Kasse" in the list of items
  for (let i = 0; i < 3; i++) {
    await page.goto(`${bazaar}/products`);
    await selectTab(page, /^Angenommen/);
    await page.getByRole('button', { name: 'Zur Kasse' }).nth(i).click();
    await page.waitForURL(/\/checkout$/);
  }
  await expect(page.getByText('Der Warenkorb ist leer')).toBeHidden();
  await snap(page, 'organizer-checkout-cart');

  await page.goto(`${bazaar}/checkout/fullscreen`);
  await page.waitForLoadState('networkidle');
  await snap(page, 'organizer-checkout-fullscreen');
});

test('settlement', async ({ page }) => {
  const bazaar = await kidsBazaar(page);
  await page.goto(`${bazaar}/cash`);
  await expect(page.getByRole('button', { name: 'Abrechnung als PDF' })).toBeVisible();
  await snap(page, 'organizer-settlement');

  await page.getByRole('button', { name: 'So kommt der Betrag zustande' }).click();
  await snap(page, 'organizer-settlement-explained');
});

test('comparison with an earlier bazaar', async ({ page }) => {
  const bazaar = await kidsBazaar(page);
  // No earlier bazaar in the demo data belongs to the same organizer
  const start = Date.parse('2027-03-13T08:00:00Z');
  const back = Date.parse('2026-09-19T12:00:00Z');
  const hour = 3_600_000;
  const answers: Record<string, unknown> = {
    getEarlierEvents: [{ _id: 'autumn', title: 'Herbstbasar Kita Sonnenschein', startDate: back }],
    compare: {
      asOf: VISUAL_BROWSER_NOW,
      current: {
        title: KIDS_BAZAAR,
        startDate: start,
        endDate: start + 10 * hour,
        until: VISUAL_BROWSER_NOW,
        sales: { revenue: 405.4, items: 21, purchases: 9, unassignedItems: 0 },
      },
      earlier: {
        title: 'Herbstbasar Kita Sonnenschein',
        startDate: back,
        endDate: back + 5 * hour,
        until: back + VISUAL_BROWSER_NOW - start,
        sales: { revenue: 312.5, items: 24, purchases: 9, unassignedItems: 0 },
      },
      earlierFinal: { revenue: 1284.5, items: 143, purchases: 61, unassignedItems: 0 },
      openConflicts: 0,
    },
  };
  await page.route(/\/api\/query\/insights\.(getEarlierEvents|compare)/, (route) =>
    route.fulfill({
      json: { topics: [], value: answers[route.request().url().split('insights.')[1]] },
    })
  );
  await page.goto(`${bazaar}/cash`);
  await expect(page.getByText('30 % mehr')).toBeVisible();
  await snap(page, 'organizer-comparison');
});

test('purchases and receipts', async ({ page }) => {
  const bazaar = await kidsBazaar(page);
  await page.goto(`${bazaar}/receipts`);
  await expect(page.getByText(/^7 Einkäufe /)).toBeVisible();
  await snap(page, 'organizer-receipts');
  await page.getByRole('searchbox').fill('a');
  await expect(page.getByRole('list', { name: 'Vorschläge' })).toBeVisible();
  await snap(page, 'organizer-receipts-people', { viewport: true });
  await page.getByRole('searchbox').fill('');

  await page.getByRole('link', { name: /Kinderfahrrad 16 Zoll/ }).click();
  await expect(page.getByTestId('receipt')).toBeVisible();
  await snap(page, 'organizer-receipt');
  // The search cleared just before must not lead back to the list
  await expect(page.getByTestId('receipt')).toBeVisible();
});

test('promotion', async ({ page }) => {
  // The page saves every change: answered here, so the overview's step "Werbung machen"
  // stays open whichever test runs first
  await page.route('**/api/mutation/promos.savePromo', (route) =>
    route.fulfill({ json: { value: null, topics: [] } })
  );
  const bazaar = await kidsBazaar(page);
  await page.goto(`${bazaar}/promo`);
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await snap(page, 'organizer-promo');

  for (const [name, format] of [
    ['flyer', 'Flyer'],
    ['post', 'Beitrag'],
    ['story', 'Story'],
    ['banner', 'Banner'],
  ] as const) {
    await page.getByRole('button', { name: format, exact: true }).click();
    await page.waitForLoadState('networkidle');
    await snap(page, `organizer-promo-${name}`);
  }
});

test('settings', async ({ page }) => {
  const bazaar = await kidsBazaar(page);
  await page.goto(`${bazaar}/settings`);
  await expect(page.getByRole('tab', { name: 'Termin & Ort' })).toBeVisible();
  await snap(page, 'organizer-settings');
  await page.getByRole('combobox', { name: /^Einstellung suchen/ }).fill('Rabatt');
  await expect(page.getByRole('option').first()).toBeVisible();
  await snap(page, 'organizer-settings-search', { viewport: true });
  await page.keyboard.press('Escape');

  for (const [name, tab] of [
    ['participation', 'Mitmachen'],
    ['fees', 'Gebühren'],
    ['dropoff', 'Abgabe'],
    ['items', 'Artikel'],
    ['sale', 'Verkauf'],
  ] as const) {
    await selectTab(page, tab, { exact: true });
    await snap(page, `organizer-settings-${name}`);
  }
});

// Nothing sold yet: afterwards a bazaar can no longer be deleted
test('settings: deleting the bazaar', async ({ page }) => {
  await login(page, USERS.newOrganizer, 'organizer');
  await page.goto(`${await bazaarPath(page, PENDING_BAZAAR)}/settings`);
  await openAndSnap(
    page,
    page.getByRole('button', { name: 'Basar löschen' }),
    'organizer-settings-delete'
  );
});

// Without sellers yet: with them only limits that are there could still be changed
test('settings: limits for single categories', async ({ page }) => {
  await login(page, USERS.newOrganizer, 'organizer');
  await page.goto(`${await bazaarPath(page, PENDING_BAZAAR)}/settings?tab=items`);
  await page.getByRole('button', { name: /^Grenzen für einzelne Kategorien/ }).click();
  await page.getByRole('spinbutton', { name: 'Höchstzahl für Fahrräder', exact: true }).fill('5');
  await page.getByRole('button', { name: 'Grenzen für Unterkategorien von Fahrräder' }).click();
  await page.getByRole('spinbutton', { name: 'Höchstzahl für E-Bikes & Pedelecs' }).fill('2');
  await snap(page, 'organizer-settings-category-limits');
});

// Bazaars of other organizers in the other states of their life
const OTHER_BAZAARS = [
  ['upcoming', USERS.skiOrganizer, SKI_BAZAAR],
  ['ended', USERS.pastOrganizer, YARD_SALE],
  ['ended-long-ago', USERS.pastOrganizer, BOOK_SALE],
  ['pending-approval', USERS.newOrganizer, PENDING_BAZAAR],
  ['rejected', USERS.newOrganizer, REJECTED_BAZAAR],
] as const;

for (const [name, email, title] of OTHER_BAZAARS) {
  test(`bazaar ${name}`, async ({ page }) => {
    await login(page, email, 'organizer');
    const bazaar = await bazaarPath(page, title);
    await expect(page.getByTestId('overview-band')).toContainText(title);
    await snap(page, `organizer-${name}`);
    await page.goto(`${bazaar}/sellers`);
    await page.waitForLoadState('networkidle');
    await snap(page, `organizer-${name}-sellers`);
    await page.goto(`${bazaar}/cash`);
    await page.waitForLoadState('networkidle');
    await snap(page, `organizer-${name}-settlement`);
  });
}

test('new bazaar', async ({ page }) => {
  await login(page, USERS.organizer, 'organizer');
  await page.goto('/events/new');
  await expect(page.getByRole('button', { name: /^Ohne Vorlage/ })).toBeVisible();
  await snap(page, 'organizer-new-template');

  await page.getByRole('button', { name: /^Kinderbasar/ }).click();
  await expect(page.getByRole('heading', { name: 'Wann und wo?' })).toBeVisible();
  await snap(page, 'organizer-new-when-where');

  // "Weiter" without a date shows what is missing
  await page.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect(page.locator('#startDay')).toHaveAccessibleDescription(/Bitte ein Datum wählen/);
  await expect(page.locator('#endTime')).not.toHaveAttribute('aria-invalid', 'true');
  await snap(page, 'organizer-new-when-where-errors');
});

test('new bazaar from the last one', async ({ page }) => {
  await login(page, USERS.pastOrganizer, 'organizer');
  await bazaarPath(page, YARD_SALE);
  await page.getByRole('link', { name: 'Nächsten Basar anlegen' }).click();
  await expect(page.getByRole('heading', { name: 'Wann und wo?' })).toBeVisible();
  await page.getByLabel('Datum', { exact: true }).fill('2027-10-09');
  await snap(page, 'organizer-new-from-last');
});

test('helper at the cash desk', async ({ page }) => {
  await login(page, USERS.helper, 'organizer');
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await snap(page, 'helper-home');
  const bazaar = await bazaarPath(page, KIDS_BAZAAR);
  await page.goto(`${bazaar}/checkout`);
  await page.waitForLoadState('networkidle');
  await snap(page, 'helper-checkout');
});
