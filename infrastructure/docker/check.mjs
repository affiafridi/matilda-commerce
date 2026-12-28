// Checks the production images on this computer (Phase 10 step 10.3):
//  1. builds the API, storefront and admin images and starts them with a clean database and Redis,
//     using passwords and secrets made up for this run only;
//  2. waits for every health check, then asks each server for its health address;
//  3. starts each image once without its settings and expects it to refuse to run;
//  4. stops everything and removes the check database.
// Usage: node infrastructure/docker/check.mjs   (Docker must be running)
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, 'compose.check.yml');
const secret = (bytes = 32) => randomBytes(bytes).toString('base64url');
const env = {
  ...process.env,
  CHECK_DB_PASSWORD: secret(18),
  CHECK_OWNER_PASSWORD: secret(18),
  CHECK_APP_PASSWORD: secret(18),
  CHECK_PROXY_SECRET: secret(),
  CHECK_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  CHECK_PEPPER: secret(),
  CHECK_QUOTE_SECRET: secret(),
};

function run(args, { quiet = false } = {}) {
  const result = spawnSync('docker', args, {
    env,
    stdio: quiet ? 'pipe' : 'inherit',
    encoding: 'utf8',
  });
  return { code: result.status ?? 1, out: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}
const compose = (...args) => run(['compose', '-f', file, ...args]);

const say = (line) => process.stdout.write(`${line}\n`);
const problems = [];
try {
  if (compose('up', '--build', '--detach', '--wait', '--wait-timeout', '300').code !== 0) {
    problems.push('the containers did not all start and pass their health checks');
    compose('logs', '--tail', '40');
  } else {
    for (const [name, url] of [
      ['API', 'http://localhost:4210/api/v1/health'],
      ['API readiness', 'http://localhost:4210/api/v1/health/ready'],
      ['storefront', 'http://localhost:3210/api/health'],
      ['admin', 'http://localhost:3211/api/health'],
    ]) {
      const res = await fetch(url).catch(() => null);
      say(`${name}: ${res?.status ?? 'no answer'}`);
      if (!res?.ok) problems.push(`${name} health check answered ${res?.status ?? 'nothing'}`);
    }
  }
  // Without settings, each server must stop at once with a message, never run half-configured.
  for (const image of ['matilda-api:check', 'matilda-storefront:check', 'matilda-admin:check']) {
    const bare = run(['run', '--rm', image], { quiet: true });
    const refused =
      bare.code !== 0 &&
      /Missing or invalid settings|Invalid environment configuration/.test(bare.out);
    say(`${image} without settings: ${refused ? 'refused to start' : `exit ${bare.code}`}`);
    if (!refused) problems.push(`${image} did not refuse to start without its settings`);
  }
} finally {
  compose('down', '--volumes', '--remove-orphans');
}

if (problems.length) {
  console.error(`\nContainer check failed:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
say('\nContainer check passed.');
