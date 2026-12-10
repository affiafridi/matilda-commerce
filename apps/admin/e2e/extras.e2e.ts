import { expect, test } from '@playwright/test';
import { chooseBrand, readState, stepUpIfAsked } from './support-ui';

const state = readState();
const SHOTS = process.env.SHOTS_DIR;
// The smallest valid PNG; enough for the library to accept and resize.
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64',
);

test.describe('Extras', () => {
  test.use({ storageState: state.personas.admin.storageState });

  test('makes a set with photos and a product, then manages it from a product', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const shot = async (name: string) => {
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
    };
    const set = `Balloons ${state.runId}`;
    const vase = `Vase ${state.runId}`;
    const bouquet = `Bouquet ${state.runId}`;
    await page.setViewportSize({ width: 1440, height: 900 });

    // Two products: one sold as an extra, one that offers the extras.
    for (const name of [vase, bouquet]) {
      await page.goto('/products/new');
      if (name === vase) await chooseBrand(page, 'Matilda Flower');
      await page.getByLabel('Name (English)').fill(name);
      await page.getByRole('button', { name: 'Create product' }).click();
      await stepUpIfAsked(page);
      await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
    }
    const bouquetUrl = page.url();

    await page.goto('/extras');
    await shot('01-extras-list-empty');
    await page
      .getByRole('button', { name: /New set|Create the first set/ })
      .first()
      .click();
    await page.getByLabel('English', { exact: true }).fill(set);

    // A new choice with its own photo and price.
    await page.getByRole('button', { name: 'Add a choice' }).click();
    const panel = page.getByRole('dialog', { name: /Add a choice/ });
    await shot('02-choice-kind');
    await panel.getByRole('button', { name: /Something new/ }).click();
    const choice = page.getByRole('dialog', { name: 'Add a new choice' });
    await choice.getByLabel('Upload a photo').setInputFiles({
      name: 'gold.png',
      mimeType: 'image/png',
      buffer: PIXEL,
    });
    await choice.getByLabel('Name customers see').fill('Gold balloons');
    await choice
      .getByLabel(/^Price/)
      .first()
      .fill('160');
    await choice.getByRole('button', { name: 'Most a customer can add: one more' }).click();
    await shot('03-choice-new');
    await choice.getByRole('button', { name: 'Add choice' }).click();

    // One of the shop's products as a choice.
    await page.getByRole('button', { name: 'Add a choice' }).click();
    await page.getByRole('button', { name: /One of your products/ }).click();
    const pick = page.getByRole('dialog', { name: 'Add one of your products' });
    await pick.getByLabel('Find a product').fill(vase);
    await shot('04-choice-product-search');
    await pick.getByRole('button', { name: new RegExp(vase) }).click();
    await expect(pick.getByLabel('Name customers see')).toHaveValue(vase);
    await shot('05-choice-product');
    await pick.getByRole('button', { name: 'Add choice' }).click();

    // Only on one product, for a season.
    await page.getByRole('radio', { name: /Only some products/ }).check();
    await page.getByRole('button', { name: 'Choose places' }).click();
    const places = page.getByRole('dialog', { name: 'Show it on' });
    await places.getByRole('button', { name: /^Products/ }).click();
    await places.getByLabel('Search').fill(bouquet);
    await places.getByText(bouquet).click();
    await shot('06-places');
    await places.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('switch', { name: /Only for a season/ }).check();
    await page.getByLabel('From').fill('2026-03-01');
    await page.getByLabel('Until').fill('2027-03-01');
    await expect(page.getByText(/Customers see this on product/)).toBeVisible();
    await shot('07-set-editor');
    await page.getByRole('button', { name: 'Create set' }).click();
    await stepUpIfAsked(page);
    await expect(page.getByText(/^Saved/)).toBeVisible({ timeout: 15_000 });

    await page.goto('/extras');
    await expect(page.getByRole('switch', { name: `${set} is on` })).toBeVisible();
    await shot('08-extras-list');

    // From the product: the set shows, and can be hidden there.
    await page.goto(bouquetUrl);
    await expect(page.getByText(set)).toBeVisible();
    await shot('09-product-overview');
    await page.getByRole('button', { name: 'Edit extras' }).click();
    const tab = page.getByRole('dialog', { name: 'Extras' });
    await expect(tab.getByRole('switch', { name: `Show ${set} on this product` })).toBeChecked();
    await tab.getByRole('button', { name: 'Add extras just for this product' }).click();
    await tab.getByLabel('Name', { exact: true }).fill('Add a vase');
    await shot('10-product-extras');
  });
});
