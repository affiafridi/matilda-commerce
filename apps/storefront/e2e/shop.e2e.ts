import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Page, expect, test } from '@playwright/test';

/** What launch-api.mjs put into the test database for this run. */
interface Shop {
  runId: string;
  productName: string;
  productSlug: string;
  cityName: string;
  priceMinor: number;
  feeMinor: number;
}
const shop = (): Shop =>
  JSON.parse(readFileSync(join(__dirname, '.tmp', 'shop.json'), 'utf8')) as Shop;
const aed = (minor: number) => `AED ${(minor / 100).toLocaleString('en-US')}`;

async function violations(page: Page): Promise<string[]> {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: typeof import('axe-core') }).axe;
    const result = await axe.run(document, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'],
    });
    return result.violations.map(
      (v) =>
        `${v.id}: ${v.nodes
          .map((n) => n.target.join(' '))
          .slice(0, 3)
          .join(' | ')}`,
    );
  });
}

/** Opens the product, adds one to the cart and waits until the shop has it. */
async function addToCart(page: Page): Promise<void> {
  await page.goto(`/product/${shop().productSlug}`);
  await expect(page.getByRole('heading', { level: 1, name: shop().productName })).toBeVisible();
  const added = page.waitForResponse(
    (r) => r.url().includes('/api/v1/cart') && r.request().method() === 'POST' && r.ok(),
  );
  await page.getByRole('button', { name: 'Add to cart' }).first().click();
  await added;
}

test.describe('the shop', () => {
  // The cookie question can come up on any page, a moment after it opens: it is answered the way a
  // careful visitor would, whenever it is in the way.
  test.beforeEach(async ({ page }) => {
    const choice = page.getByRole('button', { name: 'Only necessary' });
    await page.addLocatorHandler(choice, () => choice.click());
  });

  test('opens in English, left to right, and in Arabic, right to left', async ({ page }) => {
    const home = await page.goto('/');
    expect(home?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('img', { name: 'Matilda Flower' }).first()).toBeVisible();

    const arabic = await page.goto('/ar');
    expect(arabic?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });

  test('shows the product with its price, in both languages', async ({ page }) => {
    const { productSlug, productName, priceMinor, runId } = shop();
    await page.goto(`/product/${productSlug}`);
    await expect(page.getByRole('heading', { level: 1, name: productName })).toBeVisible();
    await expect(page.getByText(aed(priceMinor)).first()).toBeVisible();

    await page.goto(`/ar/product/${productSlug}`);
    await expect(page.getByRole('heading', { level: 1, name: new RegExp(runId) })).toBeVisible();
    await expect(page.getByRole('button', { name: 'أضف إلى السلة' }).first()).toBeVisible();
  });

  test('answers an unknown address with "not found"', async ({ page }) => {
    const missing = await page.goto(`/product/no-such-product-${shop().runId}`);
    expect(missing?.status()).toBe(404);
  });

  // Through the browser: only browsers send *.localhost names to this computer.
  test('tells search engines to stay away from a test shop', async ({ page }) => {
    const robots = await page.goto('/robots.txt');
    expect(robots?.status()).toBe(200);
    expect(await robots?.text()).toMatch(/Disallow: \/\s/);
  });

  test('takes a cash on delivery order from product page to thank-you page', async ({ page }) => {
    const { productName, cityName, priceMinor, feeMinor, runId } = shop();
    await addToCart(page);

    await page.goto('/cart');
    const cart = page.getByRole('main');
    await expect(cart.getByText(productName).first()).toBeVisible();
    await expect(cart.getByText(aed(priceMinor)).first()).toBeVisible();
    await cart.getByRole('link', { name: 'Checkout' }).first().click();
    await expect(page).toHaveURL(/\/checkout$/);

    // 1. Recipient. Continuing with nothing filled in names what is missing.
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Please fill this in.').first()).toBeVisible();
    // A field that shows an error carries it in its name, so fields are found by their form name.
    const field = (name: string) => page.locator(`[name="${name}"]`);
    await field('rname').fill('Layla Test');
    await field('rphone').fill('50 123 4567');
    await page.getByLabel('City').selectOption({ label: cityName });
    await field('area').fill('Dubai Marina');
    await field('addr').fill(`Tower ${runId}, flat 12`);
    await page.getByRole('button', { name: 'Continue' }).click();

    // 2. Delivery time: the first free time is already chosen.
    await expect(page.getByRole('button', { name: /Delivery time/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await page.getByRole('button', { name: 'Continue' }).click();

    // 3. The person ordering.
    await field('name').fill('Omar Test');
    await field('email').fill(`e2e-shop-${runId}@matilda.test`);
    await field('phone').fill('55 765 4321');
    await page.getByRole('button', { name: 'Continue' }).click();

    // 4. Review. The shop prices it: the delivery fee is added, and any promotion running in the
    // test database may take something off, so the total is read from the page and must stay the same.
    await expect(page.getByRole('heading', { name: 'Check your order' })).toBeVisible();
    await expect(page.getByText('Layla Test', { exact: true })).toBeVisible();
    await expect(page.getByRole('radio', { name: /Cash on delivery/ })).toBeChecked();
    const place = page.getByRole('button', { name: /Place order/ });
    const summary = page.getByRole('complementary', { name: 'Order summary' });
    await expect(summary).toContainText(aed(feeMinor));
    const total = (await place.textContent())?.match(/AED [\d,.]+/)?.[0] ?? '';
    expect(total).not.toBe('');
    await place.click();

    await expect(page).toHaveURL(/\/orders\/thank-you$/);
    await expect(page.getByRole('heading', { name: /Thank you/ })).toBeVisible();
    await expect(page.getByRole('main').getByText(total).first()).toBeVisible();

    // The cart is empty again.
    await page.goto('/cart');
    await expect(page.getByRole('main').getByText('Your cart is empty')).toBeVisible();
  });

  test('passes the accessibility checks on the main pages, on a computer and a phone', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const problems: string[] = [];
    await addToCart(page);
    const pages = ['/', '/ar', `/product/${shop().productSlug}`, '/cart', '/checkout', '/track'];
    for (const size of [
      { width: 1366, height: 800 },
      { width: 375, height: 760 },
    ]) {
      await page.setViewportSize(size);
      for (const path of pages) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        for (const v of await violations(page)) problems.push(`${size.width}px ${path} ${v}`);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        if (overflow > 1)
          problems.push(`${size.width}px ${path}: scrolls sideways by ${overflow}px`);
      }
    }
    expect(problems).toEqual([]);
  });
});
