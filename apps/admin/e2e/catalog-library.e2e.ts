import { expect, test } from '@playwright/test';
import { chooseBrand, readState, stepUpIfAsked } from './support-ui';

const state = readState();
const SHOTS = process.env.SHOTS_DIR;
// The smallest valid PNG; enough for the library to accept and resize.
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64',
);

test.describe('Catalog library', () => {
  test.use({ storageState: state.personas.admin.storageState });

  test('opens sub-categories and attribute values, and uploads a picture', async ({ page }) => {
    const shot = async (name: string) => {
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
    };
    const parent = `Parent ${state.runId}`;
    const child = `Child ${state.runId}`;
    await page.setViewportSize({ width: 1366, height: 800 });

    await page.goto('/categories');
    await chooseBrand(page, 'Matilda Flower');
    const dialog = page.getByRole('dialog');
    await page.getByRole('button', { name: 'New category' }).click();
    await dialog.getByLabel('Name (English)').fill(parent);
    await dialog.getByRole('button', { name: 'Create category' }).click();
    await stepUpIfAsked(page);
    await page.getByRole('button', { name: `Add a sub-category to ${parent}` }).click();
    await dialog.getByLabel('Name (English)').fill(child);
    await dialog.getByRole('button', { name: 'Create category' }).click();
    await stepUpIfAsked(page);
    await expect(page.getByRole('button', { name: child, exact: true })).toBeHidden();
    await page.getByRole('button', { name: `Sub-categories of ${parent}` }).click();
    await expect(page.getByRole('button', { name: child, exact: true })).toBeVisible();
    await shot('categories');
    await page.getByRole('button', { name: parent, exact: true }).click();
    await shot('category-popup');
    await page.keyboard.press('Escape');

    const attribute = `Shade ${state.runId}`;
    await page.goto('/attributes');
    await page.getByRole('button', { name: 'New attribute' }).click();
    await dialog.getByLabel('Key').fill(`shade-${state.runId}`.toLowerCase());
    await dialog.getByLabel('Type').selectOption('COLOR');
    await dialog.getByLabel('Label (English)').fill(attribute);
    await dialog.getByRole('button', { name: 'Create attribute' }).click();
    await stepUpIfAsked(page);
    await page.getByRole('button', { name: `Values of ${attribute}` }).click();
    await page.getByLabel(`New ${attribute} value`).fill('Blush pink');
    await page.getByRole('button', { name: 'Add value' }).click();
    await stepUpIfAsked(page);
    await expect(
      page.getByRole('table', { name: `${attribute} values` }).getByText('Blush pink'),
    ).toBeVisible({ timeout: 15_000 });
    await shot('attributes');

    await page.goto('/media');
    await page.getByLabel('Picture files').setInputFiles({
      name: `pixel-${state.runId}.png`,
      mimeType: 'image/png',
      // Trailing bytes make each run a new file; the library refuses duplicates.
      buffer: Buffer.concat([PIXEL, Buffer.from(state.runId)]),
    });
    await dialog.getByLabel(/^Alt text for/).fill('A test picture');
    await dialog.getByRole('button', { name: 'Upload' }).click();
    await stepUpIfAsked(page);
    await page.getByLabel('Search pictures').fill(`pixel-${state.runId}`);
    const tile = page.getByRole('list', { name: 'Pictures' }).getByRole('listitem');
    await expect(tile).toHaveCount(1);
    await shot('media');
    await tile.getByRole('button').click();
    await expect(dialog.getByText('Used on')).toBeVisible();
    await shot('media-popup');
  });
});
