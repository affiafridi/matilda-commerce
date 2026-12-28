// Starts the API for the storefront's end-to-end run against the TEST database on port 4200.
//  - applies migrations and the dev seed tier (idempotent; it adds flower.localhost)
//  - adds this run's shop data (shop-fixture.mjs) and writes what the tests need to e2e/.tmp
// Never points at the development database: it refuses to start without TEST_DATABASE_URL.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildShop } from './shop-fixture.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const apiDir = resolve(here, '../../api');
const tmp = join(here, '.tmp');
const port = process.env.E2E_SHOP_PORT ?? '3112';

process.loadEnvFile(join(apiDir, '.env'));
// Development-only switches never reach the test API.
delete process.env.DEV_SKIP_MFA;
const testUrl = process.env.TEST_DATABASE_URL;
const testOwnerUrl = process.env.TEST_MIGRATION_DATABASE_URL;
if (!testUrl || !testOwnerUrl) {
  console.error('TEST_DATABASE_URL and TEST_MIGRATION_DATABASE_URL must be set in apps/api/.env');
  process.exit(1);
}

const env = {
  ...process.env,
  NODE_ENV: 'test',
  LOG_LEVEL: 'warn',
  PORT: '4200',
  DATABASE_URL: testUrl,
  MIGRATION_DATABASE_URL: testOwnerUrl,
  CORS_ORIGINS: `http://flower.localhost:${port}`,
  SWAGGER_ENABLED: 'false',
  DEV_SKIP_MFA: 'false',
};

const require = createRequire(join(apiDir, 'package.json'));
execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
  cwd: apiDir,
  env,
  stdio: 'inherit',
});
execFileSync(process.execPath, [join(apiDir, 'dist/cli/seed.js'), 'dev'], {
  cwd: apiDir,
  env,
  stdio: 'inherit',
});

mkdirSync(tmp, { recursive: true });
const shop = await buildShop(apiDir, testOwnerUrl);
writeFileSync(join(tmp, 'shop.json'), JSON.stringify(shop, null, 2));

const api = spawn(process.execPath, [join(apiDir, 'dist/main.js')], {
  cwd: apiDir,
  env,
  stdio: ['ignore', 'inherit', 'inherit'],
});
api.on('exit', (code) => process.exit(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => api.kill(signal));
