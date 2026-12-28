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
    await dialog
      .getByRole('group', { name: /^English/ })
      .getByLabel('Name', { exact: true })
      .fill(parent);
    await dialog.getByRole('button', { name: 'Create category' }).click();
    await stepUpIfAsked(page);
    await page.getByRole('button', { name: `Add a sub-category to ${parent}` }).click();
    await dialog
      .getByRole('group', { name: /^English/ })
      .getByLabel('Name', { exact: true })
      .fill(child);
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
    await page.getByLabel(`New ${attribute} value in English`).fill('Blush pink');
    await page.getByRole('button', { name: 'Add value' }).click();
    await stepUpIfAsked(page);
    await expect(
      page
        .getByRole('list', { name: `${attribute} values` })
        .getByRole('textbox', { name: 'Blush pink in English' }),
    ).toHaveValue('Blush pink', { timeout: 15_000 });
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

  test('makes a large photo smaller before sending it, and shows the upload', async ({ page }) => {
    await page.goto('/media');
    await chooseBrand(page, 'Matilda Flower');
    // A 4000 × 3000 photo, drawn in the browser (wider than the 3200 pixels kept).
    const base64 = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 4000;
      canvas.height = 3000;
      const context = canvas.getContext('2d')!;
      const fill = context.createLinearGradient(0, 0, 4000, 3000);
      fill.addColorStop(0, '#d8a7b1');
      fill.addColorStop(1, '#3f6e4f');
      context.fillStyle = fill;
      context.fillRect(0, 0, 4000, 3000);
      for (let i = 0; i < 4000; i++) {
        context.fillStyle = `hsl(${i % 360} 60% 60%)`;
        context.fillRect((i * 97) % 4000, (i * 61) % 3000, 40, 40);
      }
      // A different photo each run; the library refuses the same file twice.
      context.fillStyle = '#fff';
      context.font = '200px sans-serif';
      context.fillText(String(Date.now()), 200, 400);
      return canvas.toDataURL('image/jpeg', 0.95).split(',')[1]!;
    });
    const name = `big-${state.runId}`;
    // Hold the answer a moment, so the progress can be seen while the server works.
    await page.route('**/catalog/media', async (route) => {
      if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await page.getByLabel('Picture files').setInputFiles({
      name: `${name}.jpg`,
      mimeType: 'image/jpeg',
      buffer: Buffer.from(base64, 'base64'),
    });
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/^Alt text for/).fill('A large test photo');
    await dialog.getByRole('button', { name: 'Upload' }).click();
    await expect(page.getByRole('progressbar', { name: `Upload of ${name}.jpg` })).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/media-upload-progress.png` });
    await stepUpIfAsked(page);
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    await page.unroute('**/catalog/media');
    await page.getByLabel('Search pictures').fill(name);
    const tile = page.getByRole('list', { name: 'Pictures' }).getByRole('listitem');
    await expect(tile).toHaveCount(1);
    await tile.getByRole('button').click();
    await expect(page.getByRole('dialog').getByText(/^3200 × 2400 ·/)).toBeVisible();
  });
});
