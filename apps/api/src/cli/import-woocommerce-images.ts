/**
 * Adds the photos of products imported by `import-woocommerce`. Pictures are fetched only from the
 * shop's own host, kept in a download folder, and uploaded through the media service, which checks
 * the real file format and size. Safe to run again: products that already have photos are skipped.
 *
 *   node --env-file=.env dist/cli/import-woocommerce-images.js <export.csv> <download-dir>
 */
import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { PrismaService } from '../database/prisma.service';
import { withScope } from '../database/scope';
import type { AdminActor } from '../modules/admin/admin-common';
import { MediaService, putGalleryBody } from '../modules/catalog/media/media.service';
import { AuthorizationService } from '../modules/iam/authorization/authorization.service';
import { can } from '../modules/iam/authorization/scope';
import { cleanName, imageUrls, kindOf, parseCsv } from './woocommerce-map';

const BRAND = 'matilda-flower';
const HOST = 'matildaflower.com';
const GALLERY_LIMIT = 30;

async function download(url: string, directory: string): Promise<Buffer> {
  const cached = join(directory, createHash('sha256').update(url).digest('hex'));
  try {
    return await readFile(cached);
  } catch {
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    await writeFile(cached, data);
    return data;
  }
}

async function main(): Promise<void> {
  const [file, directory] = process.argv.slice(2);
  if (!file || !directory) {
    throw new Error('Usage: import-woocommerce-images <export.csv> <download-dir>');
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('This import is for development until the owner has checked the data');
  }
  await mkdir(directory, { recursive: true });
  const flowers = parseCsv(await readFile(file, 'utf8')).filter(
    (r) => r['Type'] !== 'variation' && kindOf(r) === 'flower',
  );

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const prisma = app.get(PrismaService);
    const authorization = app.get(AuthorizationService);
    const media = app.get(MediaService);

    const brandId = await withScope(
      prisma.client,
      { brandIds: [], platform: true },
      async (tx) => (await tx.brand.findUniqueOrThrow({ where: { slug: BRAND } })).id,
    );

    let actor: AdminActor | undefined;
    for (const staff of await prisma.client.staffUser.findMany({ where: { status: 'ACTIVE' } })) {
      const grants = await authorization.loadGrants(staff.id);
      if (can(grants, 'media.manage', { brandId })) {
        actor = { staffId: staff.id, sessionId: 'woocommerce-import', grants };
        break;
      }
    }
    if (!actor) throw new Error('No active staff account may manage media for this brand');

    const assets = new Map<string, string>();
    const failures: string[] = [];
    let bytes = 0;
    let attached = 0;
    let products = 0;

    for (const source of flowers) {
      const code = `MF-${source['ID']}`;
      const name = cleanName(source['Name'] ?? '');
      const product = await withScope(prisma.client, { brandIds: [brandId] }, (tx) =>
        tx.product.findFirst({
          where: {
            deletedAt: null,
            OR: [{ sku: code }, { variations: { some: { sku: { startsWith: `${code}-` } } } }],
          },
          select: { id: true, _count: { select: { ProductMediaProductRel0: true } } },
        }),
      );
      if (!product) {
        failures.push(`${name}: product not found`);
        continue;
      }
      if (product._count.ProductMediaProductRel0 > 0) continue;

      const gallery: string[] = [];
      for (const url of imageUrls(source['Images'] ?? '', HOST).slice(0, GALLERY_LIMIT)) {
        try {
          const buffer = await download(url, directory);
          const sha256 = createHash('sha256').update(buffer).digest('hex');
          let id = assets.get(sha256);
          if (!id) {
            const existing = await withScope(prisma.client, { brandIds: [brandId] }, (tx) =>
              tx.mediaAsset.findFirst({ where: { brandId, sha256 }, select: { id: true } }),
            );
            id =
              existing?.id ??
              (
                await media.upload(
                  actor,
                  brandId,
                  { buffer, originalname: decodeURIComponent(url.split('/').pop() ?? 'image') },
                  name,
                )
              ).id;
            assets.set(sha256, id);
            bytes += buffer.length;
          }
          if (!gallery.includes(id)) gallery.push(id);
        } catch (err) {
          failures.push(`${name}: ${url} (${err instanceof Error ? err.message : String(err)})`);
        }
      }
      if (gallery.length === 0) continue;
      await media.putGallery(
        actor,
        brandId,
        product.id,
        putGalleryBody.parse({ items: gallery.map((mediaAssetId) => ({ mediaAssetId })) }),
      );
      attached += gallery.length;
      products++;
    }

    process.stdout.write(
      `Attached ${attached} photos to ${products} products; ${assets.size} files, ` +
        `${(bytes / 1_048_576).toFixed(1)} MB. Failures: ${failures.length}\n` +
        failures.map((f) => `  ${f}\n`).join(''),
    );
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
  process.exit(1);
});
