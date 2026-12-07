import { type Page, expect, test } from '@playwright/test';
import { chooseBrand, readState, stepUpIfAsked } from './support-ui';

/** Content, search and marketing screens (Phase 7 steps 7.11 and 7.12). */

const state = readState();
const run = state.runId.toLowerCase().replace(/[^a-z0-9]/g, '');

async function chooseFlower(page: Page): Promise<void> {
  await page.goto('/products');
  await chooseBrand(page, 'Matilda Flower');
}

async function open(page: Page, path: string, heading: string): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
}

test.describe('Super Admin', () => {
  test.use({ storageState: state.personas.admin.storageState });

  test('asks for a brand on every content and marketing screen', async ({ page }) => {
    for (const [path, heading] of [
      ['/content/pages', 'Pages and blog'],
      ['/content/blog-categories', 'Blog categories'],
      ['/content/banners', 'Banners'],
      ['/content/menus', 'Menus and footer'],
      ['/seo/checks', 'Search checks'],
      ['/seo/settings', 'Search settings'],
      ['/seo/redirects', 'Redirects'],
      ['/seo/feeds', 'Product feed and robots'],
      ['/tracking', 'Tracking'],
      ['/campaigns', 'Campaigns'],
    ] as const) {
      await open(page, path, heading);
      await expect(page.getByText(/choose a brand/i).first()).toBeVisible();
    }
  });

  test('writes a page, publishes it and previews what was saved', async ({ page }) => {
    const title = `E2E page ${run}`;
    const sentence = `Fresh flowers, written in run ${run}.`;
    await chooseFlower(page);
    await open(page, '/content/pages', 'Pages and blog');
    await page.getByRole('button', { name: 'Add page' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel('Title (English)').fill(title);
    await drawer.getByRole('button', { name: 'Create draft' }).click();

    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    await expect(page.getByLabel('Address (English)')).toHaveValue(`e2e-page-${run}`);
    await page.getByLabel('Kind of section').selectOption('TEXT');
    await page.getByRole('button', { name: 'Add section' }).click();
    const editor = page.getByRole('textbox', { name: 'Text (English)' });
    await editor.click();
    await editor.pressSequentially(sentence);
    await expect(page.getByRole('button', { name: 'Publish', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Save draft' }).click();

    const publish = page.getByRole('button', { name: 'Publish', exact: true });
    await expect(publish).toBeEnabled();
    await publish.click();
    await page.getByRole('button', { name: 'Publish now' }).click();
    await stepUpIfAsked(page);
    await expect(page.getByText('Published', { exact: true }).first()).toBeVisible();
    await expect(
      page.getByRole('table', { name: 'Earlier publications' }).getByText('Current'),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Preview' }).click();
    await expect(page.getByRole('dialog').getByText(sentence)).toBeVisible();
  });

  test('keeps a blog category, a menu and a banner rule', async ({ page }) => {
    await chooseFlower(page);
    await open(page, '/content/blog-categories', 'Blog categories');
    await page.getByRole('button', { name: 'Add category' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel('Name (English)').fill(`Guides ${run}`);
    await drawer.getByLabel('Address (English)').fill(`guides-${run}`);
    await drawer.getByRole('button', { name: 'Save category' }).click();
    await expect(drawer).toBeHidden();
    await expect(page.getByRole('button', { name: `Guides ${run}` })).toBeVisible();

    await open(page, '/content/menus', 'Menus and footer');
    await page.getByLabel('Place').selectOption('FOOTER');
    await page.getByRole('button', { name: 'Add entry', exact: true }).click();
    const entry = page.getByRole('listitem', { name: /^Entry \d+$/ }).last();
    await entry.getByLabel('Label (English)').first().fill(`About ${run}`);
    await entry.getByLabel('Link', { exact: true }).first().selectOption('PATH');
    await entry.getByLabel('Link: address').first().fill('/about');
    await page.getByRole('button', { name: 'Save menu' }).click();
    await page.getByRole('button', { name: 'Publish menu' }).click();
    await stepUpIfAsked(page);
    await expect(page.getByText('Published and up to date.')).toBeVisible();

    await open(page, '/content/banners', 'Banners');
    await page.getByRole('button', { name: 'Add banner' }).click();
    const banner = page.getByRole('dialog');
    await banner.getByRole('button', { name: 'Save banner' }).click();
    await expect(banner.getByRole('alert')).toContainText('Choose a picture');
  });

  test('adds a redirect, refuses a loop and saves search settings', async ({ page }) => {
    await chooseFlower(page);
    await open(page, '/seo/redirects', 'Redirects');
    const add = async (from: string, to: string) => {
      await page.getByRole('button', { name: 'Add redirect' }).click();
      const drawer = page.getByRole('dialog');
      await drawer.getByLabel('Old address').fill(from);
      await drawer.getByLabel('Leads to').fill(to);
      await drawer.getByRole('button', { name: 'Save redirect' }).click();
      return drawer;
    };
    await expect(await add(`/old-${run}`, `/new-${run}`)).toBeHidden();
    await expect(page.getByRole('button', { name: `/old-${run}` })).toBeVisible();
    const looping = await add(`/new-${run}`, `/old-${run}`);
    await expect(looping.getByRole('alert')).toContainText(/itself|redirect/i);
    // A refused change also says so in a popup, which is closed first.
    await page.getByRole('alertdialog').getByRole('button', { name: 'Go back and fix' }).click();
    await looping.getByRole('button', { name: 'Cancel' }).click();

    await open(page, '/seo/settings', 'Search settings');
    await page.getByLabel('Product title').fill(`{name} ${run} | {brand}`);
    const saved = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().includes('/settings/en'),
    );
    await page.getByRole('button', { name: 'Save search settings' }).click();
    expect((await saved).ok()).toBe(true);
    await page.reload();
    await chooseFlower(page);
    await open(page, '/seo/settings', 'Search settings');
    await expect(page.getByLabel('Product title')).toHaveValue(`{name} ${run} | {brand}`);

    await open(page, '/seo/checks', 'Search checks');
    await expect(page.getByRole('table', { name: 'Problems found' })).toBeVisible();
  });

  test('stores a tracking key without ever showing it again', async ({ page }) => {
    const secret = `e2e-secret-${run}`;
    await chooseFlower(page);
    await open(page, '/tracking', 'Tracking');
    await page.getByLabel('Google Analytics measurement ID').fill('G-E2E12345');
    await page.getByLabel('Analytics API secret', { exact: true }).fill(secret);
    await page.getByRole('button', { name: 'Save tracking settings' }).click();
    await stepUpIfAsked(page);
    await expect(page.getByText('A key is stored. Leave empty to keep it.').first()).toBeVisible();
    await expect(page.getByLabel('Analytics API secret', { exact: true })).toHaveValue('');
    expect(await page.content()).not.toContain(secret);
  });

  test('drafts a campaign and counts who would receive it', async ({ page }) => {
    const name = `E2E campaign ${run}`;
    await chooseFlower(page);
    await open(page, '/campaigns', 'Campaigns');
    await page.getByRole('button', { name: 'Add campaign' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel('Name (not shown to customers)').fill(name);
    await drawer.getByLabel('Subject').fill('Hello');
    await drawer.getByLabel('Message').fill('A short note.');
    await drawer.getByRole('button', { name: 'Save draft' }).click();
    const saved = page.getByRole('dialog').filter({ hasText: name });
    await saved.getByRole('button', { name: 'Count recipients' }).click();
    await expect(saved.getByRole('status').filter({ hasText: 'would reach' })).toBeVisible();
  });
});

test.describe('Catalog Manager', () => {
  test.use({ storageState: state.personas.catalog.storageState });

  test('has no tracking or campaigns in the menu', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation').first();
    await expect(nav.getByRole('link', { name: 'Products' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Marketing' })).toHaveCount(0);
    await page.goto('/settings');
    await expect(page.getByRole('link', { name: 'Your account and security' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Tracking and cookies' })).toHaveCount(0);
  });
});
