import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const port = process.env.E2E_SHOP_PORT ?? '3112';

// The storefront and the API must share the proxy secret, which is how the API trusts the
// hostname the storefront passes on (and so picks the brand).
process.loadEnvFile(join(__dirname, '../api/.env'));

/**
 * End-to-end tests of the storefront against a real API and the TEST database (never the
 * development one). The API runs on 4200 and the shop on 3112, so `pnpm dev` and the admin tests
 * can stay up (E2E_SHOP_PORT picks another port). The shop is opened at flower.localhost, the
 * Matilda Flower test hostname; browsers send every *.localhost name to this computer.
 * Browser: the Microsoft Edge that ships with Windows; set PLAYWRIGHT_CHANNEL elsewhere.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://flower.localhost:${port}`,
    channel: process.env.PLAYWRIGHT_CHANNEL ?? 'msedge',
    locale: 'en-GB',
    timezoneId: 'Asia/Dubai',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node e2e/launch-api.mjs',
      url: 'http://localhost:4200/api/v1/health',
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'pipe',
    },
    {
      command: `pnpm exec next dev -p ${port}`,
      port: Number(port),
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        NEXT_DIST_DIR: '.next-e2e',
        API_INTERNAL_URL: 'http://localhost:4200',
        TRUSTED_PROXY_SECRET: process.env.TRUSTED_PROXY_SECRET ?? '',
        STOREFRONT_INDEXABLE: 'false',
      },
    },
  ],
});
