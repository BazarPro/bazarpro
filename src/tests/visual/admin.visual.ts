import { test, expect, snap, openAndSnap, login, USERS } from './fixtures';

/** The admin area: every page and its tabs, with the dialogs that decide something. */

const PAGES = [
  ['overview', '/admin'],
  ['users', '/admin/users'],
  ['events', '/admin/events'],
  ['reports', '/admin/reports'],
  ['content', '/admin/content'],
  ['categories', '/admin/categories'],
  ['messages', '/admin/messages'],
  ['log', '/admin/log'],
  ['settings', '/admin/settings'],
  ['features', '/admin/features'],
  ['legal-pages', '/admin/pages'],
] as const;

for (const [name, path] of PAGES) {
  test(`page ${name}`, async ({ page }) => {
    await login(page, USERS.admin, 'administrator');
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await snap(page, `admin-${name}`);
  });
}

test('tabs', async ({ page }) => {
  await login(page, USERS.admin, 'administrator');
  for (const [path, tabs] of [
    [
      '/admin/events',
      [
        ['pending', /^Zur Freigabe/],
        ['blocked', 'Gesperrt'],
        ['running', 'Laufend'],
      ],
    ],
    [
      '/admin/users',
      [
        ['blocked', 'Gesperrt'],
        ['admins', 'Admins'],
      ],
    ],
    [
      '/admin/reports',
      [
        ['done', 'Erledigt'],
        ['dismissed', 'Abgewiesen'],
      ],
    ],
    ['/admin/messages', [['done', 'Erledigt']]],
    [
      '/admin/pages',
      [
        ['privacy', /^Datenschutzerklärung/],
        ['imprint', /^Impressum/],
      ],
    ],
  ] as const) {
    await page.goto(path);
    for (const [name, tab] of tabs) {
      await page.getByRole('tab', { name: tab }).click();
      await page.waitForLoadState('networkidle');
      await snap(page, `admin${path.replace('/admin', '').replace(/\//g, '-')}-${name}`);
    }
  }
});

test('dialogs', async ({ page }) => {
  await login(page, USERS.admin, 'administrator');
  await page.goto('/admin/users');
  await openAndSnap(page, page.getByRole('button', { name: 'Nora Neu' }), 'admin-users-details');

  await page.goto('/admin/categories');
  await openAndSnap(
    page,
    page.getByRole('button', { name: 'Bearbeiten: Kleidung' }),
    'admin-categories-edit'
  );

  await page.goto('/admin/reports');
  await openAndSnap(
    page,
    page.getByRole('button', { name: 'Artikel ausblenden' }).first(),
    'admin-reports-hide'
  );

  await page.goto('/admin/events');
  await openAndSnap(
    page,
    page.getByRole('button', { name: 'Weitere Aktionen' }).first(),
    'admin-events-actions'
  );
});
