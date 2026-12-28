/**
 * The nightly audit seals (D10-08) by hand.
 *
 *   node --env-file=.env dist/cli/audit-seal.js seal                 seal finished days now
 *   node --env-file=.env dist/cli/audit-seal.js verify               check AUDIT_SEAL_DIR
 *   node --env-file=.env dist/cli/audit-seal.js verify <folder>      check a copy, e.g. from the backups
 *
 * `verify` checks that every day is sealed, the seals link up, each day's copy matches its seal and
 * the database still holds exactly the sealed entries. It exits with 1 when anything is wrong.
 * Run it against the off-server copy too: a seal folder on the server could be rewritten along with
 * the database, the copy in the backups could not.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { loadEnv } from '../config/env';
import { PrismaClient } from '../generated/prisma/client';
import { AuditSealer } from '../modules/audit/seal/audit-sealer';

const say = (line: string) => process.stdout.write(`${line}\n`);

async function main(): Promise<void> {
  const [command, folder] = process.argv.slice(2);
  if (command !== 'seal' && command !== 'verify') {
    throw new Error('Usage: audit-seal.js seal | verify [folder]');
  }
  const env = loadEnv();
  const client = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
  });
  try {
    const sealer = new AuditSealer(client, folder ?? env.AUDIT_SEAL_DIR);
    if (command === 'seal') {
      const days = await sealer.sealPending();
      say(days.length ? `Sealed ${days.length} days: ${days.join(', ')}` : 'Nothing new to seal.');
      return;
    }
    const result = await sealer.verify();
    say(
      result.days
        ? `${result.days} sealed days in ${sealer.dir} (${result.firstDay} to ${result.lastDay}).`
        : `No sealed days in ${sealer.dir}.`,
    );
    if (result.problems.length === 0) {
      say('The audit log matches its seals.');
      return;
    }
    say(`${result.problems.length} problems:`);
    for (const problem of result.problems) say(`  - ${problem}`);
    process.exitCode = 1;
  } finally {
    await client.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
