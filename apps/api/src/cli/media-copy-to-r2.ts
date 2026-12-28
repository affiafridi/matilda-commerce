/**
 * Copies every file under MEDIA_LOCAL_DIR to the R2 bucket (R2_* settings), skipping files that
 * are already there, so it can be run again after an interruption. Run it before switching
 * MEDIA_STORAGE to r2, then once more right after the switch for anything uploaded in between.
 *
 *   node --env-file=.env dist/cli/media-copy-to-r2.js
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadEnv } from '../config/env';
import { R2MediaStorage } from '../modules/catalog/media/r2-storage';

const say = (line: string) => process.stdout.write(`${line}\n`);

async function* files(root: string, dir = root): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(root, full);
    else if (entry.isFile()) yield path.relative(root, full).split(path.sep).join('/');
  }
}

async function main(): Promise<void> {
  const env = loadEnv();
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_ENDPOINT } = env;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) {
    throw new Error(
      'Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET first.',
    );
  }
  const r2 = new R2MediaStorage({
    accountId: R2_ACCOUNT_ID,
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
    bucket: R2_BUCKET,
    ...(R2_ENDPOINT && { endpoint: R2_ENDPOINT }),
  });
  const root = path.resolve(env.MEDIA_LOCAL_DIR);
  const counts = { copied: 0, present: 0, failed: 0 };
  for await (const key of files(root)) {
    try {
      if (await r2.has(key)) counts.present++;
      else {
        await r2.put(key, await readFile(path.join(root, key)));
        counts.copied++;
      }
    } catch (error) {
      counts.failed++;
      say(`  ${key}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const done = counts.copied + counts.present + counts.failed;
    if (done % 200 === 0) say(`  ${done} files checked`);
  }
  say(`${counts.copied} copied, ${counts.present} already in R2, ${counts.failed} failed.`);
  if (counts.failed) process.exitCode = 1;
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
