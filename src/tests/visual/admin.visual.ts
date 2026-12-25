import type { Page } from '@playwright/test';
import { test, expect, snap, openAndSnap, selectTab, login, USERS } from './fixtures';

/** The admin area: every page and its tabs, with the dialogs that decide something. */

/**
 * The last login of every user (src/pages/administrator/AdminUsersPage.tsx): the other
 * tests log in at the same time, so it depends on which of them ran first. On a laptop its
 * column, on a phone the line under the name.
 */
function lastLogins(page: Page) {
  return [
    page.locator('tbody tr td:nth-child(4)'),
    page.locator('tbody tr td:first-child > div:last-child'),
  ];
}

const masks = (page: Page, path: string) => (path === '/admin/users' ? lastLogins(page) : []);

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
    await snap(page, `admin-${name}`, { mask: masks(page, path) });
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
      await selectTab(page, tab);
      await snap(page, `admin${path.replace('/admin', '').replace(/\//g, '-')}-${name}`, {
        mask: masks(page, path),
      });
      if (path === '/admin/events') {
        const table = page.locator('[data-slot="table-container"]');
        expect(await table.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
          1
        );
      }
    }
  }
});

test('dialogs', async ({ page }) => {
  await login(page, USERS.admin, 'administrator');
  await page.goto('/admin/users');
  await openAndSnap(page, page.getByRole('button', { name: 'Nora Neu' }), 'admin-users-details');
  await page.getByRole('button', { name: 'Nora Neu' }).click();
  await page.getByRole('button', { name: 'Konto sperren' }).click();
  await expect(page.locator('#moderation-reason')).toBeVisible();
  await snap(page, 'admin-users-ban', { viewport: true });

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
  await openAndSnap(
    page,
    page.getByRole('button', { name: 'Verstoß, anders gelöst' }).first(),
    'admin-reports-handled'
  );

  await page.goto('/admin/events');
  await openAndSnap(
    page,
    page.getByRole('button', { name: 'Weitere Aktionen' }).first(),
    'admin-events-actions'
  );
});
