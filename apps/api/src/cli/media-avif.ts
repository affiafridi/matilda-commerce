/**
 * Adds the AVIF copies to pictures uploaded before AVIF existed, from their kept originals.
 * Pictures that already have them are skipped, so it is safe to run again (and after a restore).
 *
 *   node --env-file=.env dist/cli/media-avif.js
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { PrismaService } from '../database/prisma.service';
import { withScope } from '../database/scope';
import { MediaService } from '../modules/catalog/media/media.service';

const say = (line: string) => process.stdout.write(`${line}\n`);

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const prisma = app.get(PrismaService);
    const media = app.get(MediaService);
    const started = Date.now();
    const result = await media.addMissingAvif(
      (fn) => withScope(prisma.client, { brandIds: [], platform: true }, fn),
      { say },
    );
    say(
      `${result.total} pictures: ${result.made} converted, ${result.skipped} already had AVIF, ` +
        `${result.failed} failed (${Math.round((Date.now() - started) / 1000)} s)`,
    );
    if (result.failed > 0) process.exitCode = 1;
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
