/**
 * Loads an approved redirect map (Phase 10 step 10.12) into a brand's redirect manager.
 *
 *   node --env-file=.env dist/cli/import-redirects.js <file.csv> --brand <slug>           preview
 *   node --env-file=.env dist/cli/import-redirects.js <file.csv> --brand <slug> --apply   load
 *
 * Without --apply nothing is written. Rows marked `review` are left out (see redirect-import.ts).
 * An address that already has a different active redirect is reported and left as it is; staff
 * change those in the admin. Loaded redirects are marked as imported, and the load is audited.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { uuidv7 } from '../common/ids/uuid7';
import { loadEnv } from '../config/env';
import { withScope } from '../database/scope';
import { PrismaClient } from '../generated/prisma/client';
import { planImport } from '../modules/seo/redirects/redirect-import';

const say = (line: string) => process.stdout.write(`${line}\n`);

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--brand');
  const brandSlug = args[args.indexOf('--brand') + 1];
  const apply = args.includes('--apply');
  if (!file || !args.includes('--brand') || !brandSlug) {
    throw new Error('Usage: import-redirects.js <file.csv> --brand <slug> [--apply]');
  }
  const plan = planImport(await readFile(file, 'utf8'));
  say(
    `${plan.load.length} to load, ${plan.skipped.length} left out, ${plan.invalid.length} invalid.`,
  );
  const waiting = plan.skipped.filter((s) => s.reason === 'still to be decided');
  if (waiting.length) say(`  ${waiting.length} rows are still marked review and are left out.`);
  for (const bad of plan.invalid) say(`  line ${bad.line}: ${bad.reason}`);
  if (plan.invalid.length) {
    process.exitCode = 1;
    say('Nothing loaded: fix the invalid rows first.');
    return;
  }

  const env = loadEnv();
  const client = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
  });
  try {
    const brand = await withScope(client, { brandIds: [], platform: true }, (tx) =>
      tx.brand.findUnique({ where: { slug: brandSlug }, select: { id: true, name: true } }),
    );
    if (!brand) throw new Error(`No brand with the slug ${brandSlug}.`);
    const counts = { created: 0, reactivated: 0, unchanged: 0, conflicts: 0 };
    const conflicts: string[] = [];
    await withScope(
      client,
      { brandIds: [brand.id] },
      async (tx) => {
        for (const item of plan.load) {
          const key = { brandId_fromPath: { brandId: brand.id, fromPath: item.fromPath } };
          const before = await tx.redirect.findUnique({ where: key });
          if (before?.active) {
            if (before.toTarget === item.to) counts.unchanged++;
            else {
              counts.conflicts++;
              conflicts.push(
                `${item.fromPath}: already goes to ${before.toTarget}, map says ${item.to}`,
              );
            }
            continue;
          }
          if (!apply) {
            counts[before ? 'reactivated' : 'created']++;
            continue;
          }
          const data = { toTarget: item.to, status: 301, source: 'IMPORT' as const, active: true };
          const row = before
            ? await tx.redirect.update({ where: { id: before.id }, data })
            : await tx.redirect.create({
                data: { id: uuidv7(), brandId: brand.id, fromPath: item.fromPath, ...data },
              });
          counts[before ? 'reactivated' : 'created']++;
          await tx.notFoundHit.updateMany({
            where: { brandId: brand.id, path: item.fromPath },
            data: { resolvedRedirectId: row.id },
          });
        }
        if (apply) {
          await tx.auditLog.create({
            data: {
              actorType: 'SYSTEM',
              brandId: brand.id,
              action: 'seo.redirect.import',
              targetType: 'brand',
              targetId: brand.id,
              after: { file: path.basename(file), ...counts },
            },
          });
        }
      },
      { timeout: 120_000 },
    );
    const verb = apply ? '' : 'would be ';
    say(
      `${brand.name}: ${counts.created} ${verb}created, ${counts.reactivated} ${verb}switched back on, ` +
        `${counts.unchanged} already in place, ${counts.conflicts} conflicts.`,
    );
    for (const c of conflicts) say(`  ${c}`);
    if (!apply) say('Preview only: add --apply to load them.');
  } finally {
    await client.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
