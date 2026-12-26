import { test, expect, type Page } from '@playwright/test';
import {
  createShowcase,
  login,
  loginAs,
  ORGANIZER,
  SELLER,
  expectToast,
} from '../helpers/features';

test.describe.configure({ timeout: 120_000 });

async function add(page: Page, id: string) {
  const input = page.getByLabel('Artikel-Code');
  await input.fill(id);
  await input.press('Enter');
}
async function configure(page: Page, eventId: string) {
  await login(page, ORGANIZER);
  const path = '/events/view/' + eventId;
  await page.goto(path + '/settings?tab=items');
  const proofs = page.getByRole('checkbox', { name: 'Kaufnachweise' });
  await expect(proofs).not.toBeChecked();
  await proofs.click();
  await page.getByRole('combobox', { name: 'Für welche Artikel?' }).selectOption('suggest');
  await page.getByRole('checkbox', { name: /Käufer dürfen dem Verkäufer/ }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expectToast(page, 'Basar gespeichert');
  await page.goto(path + '/checkout');
}

test('mixed cart gives the buyer only the selected proof and shares contact on consent', async ({
  page,
  browser,
}, info) => {
  const { eventId, products, title } = createShowcase(info, 'Kaufnachweis');
  await configure(page, eventId);
  await add(page, products.mtb);
  // Its price is agreed with a buyer, so the desk asks first
  await page.getByRole('button', { name: 'Ja, 330,00 €' }).click();
  await add(page, products.kids);
  const picker = page.locator('details').filter({ hasText: 'Kaufnachweise' });
  await expect(picker.getByLabel(/Mountainbike/)).toBeChecked();
  await expect(picker.getByLabel(/Kinderrad/)).not.toBeChecked();
  await picker.getByLabel(/Fahrradcodierung/).fill('EIN-12345');
  await page.getByLabel('402,00 € erhalten').check();
  await page.getByRole('button', { name: 'Verkauf abschließen' }).click();
  const link = page.getByRole('link', { name: 'Kaufnachweise' });
  await expect(link).toHaveAttribute('href', /\/proof#.+/);
  const buyer = await browser.newPage({ locale: 'de-DE' });
  try {
    await buyer.goto((await link.getAttribute('href'))!);
    await expect(buyer.getByRole('article')).toHaveCount(1);
    await expect(buyer.getByRole('article')).toContainText('EIN-12345');
    await expect(buyer.getByRole('article')).toContainText('330,00 €');
    await expect(buyer.getByText(/Kinderrad/)).toHaveCount(0);
    await buyer.getByLabel('Vor- und Nachname').fill('Erika Beispiel');
    await buyer.getByLabel('E-Mail-Adresse', { exact: true }).fill('erika@example.org');
    const send = buyer.getByRole('button', { name: 'Daten an Verkäufer senden' });
    await expect(send).toBeDisabled();
    const download = buyer.waitForEvent('download');
    await buyer.getByText('Kaufnachweis als PDF').click();
    const buyerFile = (await download).suggestedFilename();
    expect(buyerFile).toMatch(/^Kaufnachweis-.*\.pdf$/);
    await buyer.getByLabel(/Ich willige ein/).check();
    await send.click();
    await expect(buyer.getByText('Daten wurden freigegeben.')).toBeVisible();
    const seller = await loginAs(page, SELLER);
    try {
      await seller.goto('/my-sales');
      const row = seller
        .locator('section')
        .filter({ hasText: title })
        .getByRole('listitem')
        .filter({ hasText: /Mountainbike Scott/ });
      const pdf = seller.waitForEvent('download');
      await row.getByRole('button', { name: 'Kaufnachweis' }).click();
      expect((await pdf).suggestedFilename()).toBe(buyerFile);
    } finally {
      await seller.context().close();
    }
    await buyer.reload();
    await expect(buyer.getByLabel('Vor- und Nachname')).toHaveValue('');
    await buyer.getByLabel('Vor- und Nachname').press('Enter');
    await expect(buyer.getByRole('alertdialog')).toHaveCount(0);
    await buyer.getByRole('button', { name: 'Einwilligung widerrufen' }).click();
    await buyer
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Einwilligung widerrufen' })
      .click();
    await expect(buyer.getByText('Einwilligung widerrufen.')).toBeVisible();
  } finally {
    await buyer.close();
  }
});

test('cash desk can omit a suggested proof and sell without buyer data', async ({ page }, info) => {
  const { eventId, products } = createShowcase(info, 'Ohne Nachweis');
  await configure(page, eventId);
  await add(page, products.folding);
  const choice = page.getByRole('checkbox', { name: /Faltrad Brompton/ });
  await expect(choice).toBeChecked();
  await choice.uncheck();
  await page.getByLabel('600,00 € erhalten').check();
  await page.getByRole('button', { name: 'Verkauf abschließen' }).click();
  await expect(page.getByText('1 Artikel verkauft')).toBeVisible();
  await expect(page.getByText('QR-Code für Käufer')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Kaufnachweise' })).toHaveCount(0);
});

test('unknown proof links expose neither details nor contact form', async ({ page }) => {
  await page.goto('/proof#00000000-0000-4000-8000-000000000000');
  await expect(page.getByText(/^Nachweis nicht verfügbar/)).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
});
