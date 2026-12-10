/**
 * One-off: turns identical per-product add-on groups (what the WooCommerce import used to write on
 * every product) into shared sets of the extras library, so a price or a photo is changed once.
 *
 * - A set that is the same on several products becomes one library set.
 * - When it is on at least half of the brand's products it is assigned to the whole brand, and
 *   hidden on the products that did not have it; otherwise it is assigned to each product. Either
 *   way every product offers exactly what it offered before.
 * - Carts that hold one of the old choices are moved to the same choice of the new set.
 * - It only plans, unless --apply is given.
 *
 *   node --env-file=.env dist/cli/consolidate-extras.js --brand matilda-flower [--apply]
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { PrismaService } from '../database/prisma.service';
import { withScope } from '../database/scope';
import type { AdminActor } from '../modules/admin/admin-common';
import { ExtrasService, extrasGroupBody } from '../modules/catalog/extras.service';
import { AuthorizationService } from '../modules/iam/authorization/authorization.service';
import { can } from '../modules/iam/authorization/scope';

const say = (line: string) => process.stdout.write(`${line}\n`);
const arg = (name: string) => {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
};

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') throw new Error('Run this against development first');
  const slug = arg('brand');
  if (!slug) throw new Error('Name the brand: --brand matilda-flower');
  const apply = process.argv.includes('--apply');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const prisma = app.get(PrismaService);
    const extras = app.get(ExtrasService);
    const authorization = app.get(AuthorizationService);
    const brandId = await withScope(
      prisma.client,
      { brandIds: [], platform: true },
      async (tx) => (await tx.brand.findUniqueOrThrow({ where: { slug } })).id,
    );
    let actor: AdminActor | undefined;
    for (const staff of await prisma.client.staffUser.findMany({ where: { status: 'ACTIVE' } })) {
      const grants = await authorization.loadGrants(staff.id);
      if (can(grants, 'products.edit', { brandId }) && can(grants, 'pricing.edit', { brandId })) {
        actor = { staffId: staff.id, sessionId: 'consolidate-extras', grants };
        break;
      }
    }
    if (!actor) throw new Error('No active staff account may edit products and prices here');
    const staff = actor;

    const { groups, productCount, taken } = await withScope(
      prisma.client,
      { brandIds: [brandId] },
      async (tx) => ({
        groups: await tx.addonGroup.findMany({
          where: { brandId, productId: { not: null } },
          include: {
            translations: true,
            items: { include: { translations: true, prices: true }, orderBy: { sortOrder: 'asc' } },
          },
        }),
        productCount: await tx.product.count({ where: { brandId, deletedAt: null } }),
        taken: new Set(
          (
            await tx.addonGroup.findMany({
              where: { brandId, productId: null },
              select: { key: true },
            })
          ).map((g) => g.key),
        ),
      }),
    );

    const identity = (i: (typeof groups)[number]['items'][number]) =>
      i.kind === 'INLINE' ? `i:${i.key}` : `p:${i.addonProductId}:${i.addonVariationId ?? ''}`;
    const signature = (g: (typeof groups)[number]) =>
      JSON.stringify([
        g.key,
        g.required,
        g.minSelect,
        g.maxSelect,
        g.translations.map((t) => `${t.language}:${t.label}`).sort(),
        g.items
          .map((i) => [
            identity(i),
            i.maxQuantity,
            i.mediaAssetId,
            i.translations.map((t) => `${t.language}:${t.label}`).sort(),
            i.prices.map((p) => `${p.marketId}:${p.currencyCode}:${p.deltaMinor}`).sort(),
          ])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      ]);
    const bySignature = new Map<string, typeof groups>();
    for (const g of groups)
      bySignature.set(signature(g), [...(bySignature.get(signature(g)) ?? []), g]);

    let sets = 0;
    for (const same of bySignature.values()) {
      const first = same[0]!;
      const label = first.translations.find((t) => t.language === 'en')?.label ?? first.key;
      if (same.length < 2) {
        say(`left alone: ${first.key} (${label}) is on one product only`);
        continue;
      }
      const wide = same.length * 2 >= productCount;
      say(
        `${apply ? 'merging' : 'would merge'}: ${first.key} (${label}) on ${same.length} products → ${wide ? 'whole brand' : 'those products'}`,
      );
      if (!apply) continue;
      let key = first.key;
      for (let n = 2; taken.has(key); n++) key = `${first.key}-${n}`.slice(0, 60);
      taken.add(key);
      const made = (await extras.create(
        staff,
        brandId,
        extrasGroupBody.parse({
          key,
          required: first.required,
          minSelect: first.minSelect,
          maxSelect: first.maxSelect,
          sortOrder: first.sortOrder,
          translations: first.translations.map((t) => ({ language: t.language, label: t.label })),
          items: first.items.map((i) => ({
            kind: i.kind,
            ...(i.kind === 'INLINE'
              ? { key: i.key }
              : { productId: i.addonProductId, variationId: i.addonVariationId }),
            maxQuantity: i.maxQuantity,
            sortOrder: i.sortOrder,
            mediaAssetId: i.mediaAssetId,
            translations: i.translations.map((t) => ({ language: t.language, label: t.label })),
            prices: i.prices.map((p) => ({
              marketId: p.marketId,
              currency: p.currencyCode,
              delta: p.deltaMinor,
            })),
          })),
        }),
      )) as { id: string; items: Array<{ id: string; identity: string }> };
      const onProducts = new Set(same.map((g) => g.productId!));
      const assignments = wide
        ? [
            {
              scope: 'BRAND' as const,
              effect: 'SHOW' as const,
              sortOrder: 0,
              startsAt: null,
              endsAt: null,
            },
            ...(
              await withScope(prisma.client, { brandIds: [brandId] }, (tx) =>
                tx.product.findMany({
                  where: { brandId, deletedAt: null, id: { notIn: [...onProducts] } },
                  select: { id: true },
                }),
              )
            ).map((p) => ({
              scope: 'PRODUCT' as const,
              targetId: p.id,
              effect: 'HIDE' as const,
              sortOrder: 0,
              startsAt: null,
              endsAt: null,
            })),
          ]
        : [...onProducts].map((id) => ({
            scope: 'PRODUCT' as const,
            targetId: id,
            effect: 'SHOW' as const,
            sortOrder: 0,
            startsAt: null,
            endsAt: null,
          }));
      await extras.putAssignments(staff, brandId, made.id, { assignments });
      // Carts that hold an old choice keep it, as the same choice of the new set; then the old
      // per-product groups go.
      const fresh = new Map(made.items.map((i) => [i.identity, i.id]));
      await withScope(prisma.client, { brandIds: [brandId] }, async (tx) => {
        for (const old of same) {
          for (const item of old.items) {
            const to = fresh.get(identity(item));
            if (to) {
              await tx.cartLineAddon.updateMany({
                where: { addonItemId: item.id },
                data: { addonItemId: to },
              });
            }
          }
          await tx.addonGroup.delete({ where: { id: old.id } });
        }
      });
      sets++;
    }
    say(apply ? `done: ${sets} sets are now in the library` : 'plan only: run again with --apply');
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exit(1);
});
