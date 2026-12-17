/**
 * One-off import of flower products, with balloons and cards as add-ons, from a WooCommerce export.
 * Everything goes through the catalog services, so the normal permission checks, validation and
 * audit log apply. Safe to run again: products already imported (by SKU) are skipped.
 *
 *   node --env-file=.env dist/cli/import-woocommerce.js <export.csv> [review.csv]
 */
import 'reflect-metadata';
import { readFile, writeFile } from 'node:fs/promises';
import { NestFactory } from '@nestjs/core';
import { slugify } from '@matilda/validation';
import { AppModule } from '../app.module';
import { PrismaService } from '../database/prisma.service';
import { withScope } from '../database/scope';
import type { AdminActor } from '../modules/admin/admin-common';
import { ExtrasService, extrasGroupBody } from '../modules/catalog/extras.service';
import { AttributesService, createAttributeBody } from '../modules/catalog/attributes.service';
import { PricingService, putPricesBody } from '../modules/catalog/pricing.service';
import { ProductsService, createProductBody } from '../modules/catalog/products.service';
import { TaxonomyService, createTaxonomyBody } from '../modules/catalog/taxonomy.service';
import {
  VariationsService,
  generateVariationsBody,
  productAttributesBody,
} from '../modules/catalog/variations.service';
import { AuthorizationService } from '../modules/iam/authorization/authorization.service';
import { can } from '../modules/iam/authorization/scope';
import {
  COLOURS,
  type Row,
  attributesOf,
  cleanName,
  kindOf,
  parseCsv,
  plainText,
  planCategories,
  stemCount,
  suggestColours,
  toMinorUnits,
} from './woocommerce-map';

const BRAND = 'matilda-flower';
const CURRENCY = 'AED';

const en = (label: string) => [{ language: 'en', label }];
const sizeKey = (value: string): string => {
  const stems = stemCount(value);
  return stems === null ? slugify(value.split(' ')[0] ?? value) : String(stems);
};
const csvCell = (value: string) => `"${value.replace(/"/g, '""')}"`;

async function main(): Promise<void> {
  const [file, review] = process.argv.slice(2);
  if (!file) throw new Error('Usage: import-woocommerce <export.csv> [review.csv]');
  if (process.env.NODE_ENV === 'production') {
    throw new Error('This import is for development until the owner has checked the data');
  }

  const rows = parseCsv(await readFile(file, 'utf8'));
  const parents = rows.filter((r) => r['Type'] !== 'variation');
  const variationsOf = (parent: Row) =>
    rows.filter((r) => r['Type'] === 'variation' && r['Parent'] === `id:${parent['ID']}`);
  const variationsBySku = (parent: Row) =>
    parent['SKU']
      ? rows.filter((r) => r['Type'] === 'variation' && r['Parent'] === parent['SKU'])
      : [];
  const children = (parent: Row) => [...variationsOf(parent), ...variationsBySku(parent)];

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const prisma = app.get(PrismaService);
    const authorization = app.get(AuthorizationService);
    const products = app.get(ProductsService);
    const taxonomy = app.get(TaxonomyService);
    const attributes = app.get(AttributesService);
    const variations = app.get(VariationsService);
    const pricing = app.get(PricingService);
    const extras = app.get(ExtrasService);

    const { brandId, marketId } = await withScope(
      prisma.client,
      { brandIds: [], platform: true },
      async (tx) => {
        const brand = await tx.brand.findUniqueOrThrow({ where: { slug: BRAND } });
        const market = await tx.market.findFirstOrThrow({ where: { brandId: brand.id } });
        return { brandId: brand.id, marketId: market.id };
      },
    );

    let actor: AdminActor | undefined;
    for (const staff of await prisma.client.staffUser.findMany({ where: { status: 'ACTIVE' } })) {
      const grants = await authorization.loadGrants(staff.id);
      if (can(grants, 'products.publish', { brandId })) {
        actor = { staffId: staff.id, sessionId: 'woocommerce-import', grants };
        break;
      }
    }
    if (!actor) throw new Error('No active staff account may publish products for this brand');
    const staff = actor;

    // Categories and collections, created once and reused by English name and parent.
    const terms = new Map<string, string>();
    const existing = await withScope(prisma.client, { brandIds: [brandId] }, async (tx) => ({
      categories: await tx.category.findMany({
        where: { deletedAt: null },
        include: { translations: true },
      }),
      collections: await tx.collection.findMany({
        where: { deletedAt: null },
        include: { translations: true },
      }),
      skus: [
        ...(await tx.product.findMany({ where: { deletedAt: null }, select: { sku: true } })),
        ...(await tx.variation.findMany({ where: { deletedAt: null }, select: { sku: true } })),
      ].flatMap((p) => (p.sku ? [p.sku] : [])),
      slugs: (await tx.productTranslation.findMany({ where: { language: 'en' } })).map(
        (t) => t.slug,
      ),
    }));
    const nameOf = (t: { translations: { language: string; name: string }[] }) =>
      t.translations.find((x) => x.language === 'en')?.name ?? '';
    for (const c of existing.categories) {
      terms.set(`categories:${c.parentId ?? ''}:${nameOf(c)}`, c.id);
    }
    for (const c of existing.collections) terms.set(`collections::${nameOf(c)}`, c.id);

    const term = async (
      kind: 'categories' | 'collections',
      name: string,
      parentId: string | null,
    ): Promise<string> => {
      const key = `${kind}:${parentId ?? ''}:${name}`;
      let id = terms.get(key);
      if (!id) {
        const body = createTaxonomyBody.parse({
          status: 'PUBLISHED',
          parentId,
          translations: [{ language: 'en', name }],
        });
        id = (await taxonomy.create(staff, brandId, kind, body)).id;
        terms.set(key, id);
      }
      return id;
    };

    // Brand-wide attributes used by the storefront filters.
    const flowers = parents.filter((p) => kindOf(p) === 'flower');
    const stemValues = new Set<string>();
    const sizeValues = new Map<string, string>();
    for (const p of flowers) {
      for (const value of attributesOf(p).flatMap((a) => a.values)) {
        const stems = stemCount(value);
        if (stems === null) sizeValues.set(sizeKey(value), value);
        else stemValues.add(String(stems));
      }
    }
    const ensureAttribute = async (
      key: string,
      kind: 'TEXT' | 'NUMBER' | 'COLOR',
      label: string,
      values: { key: string; label: string; colorHex?: string }[],
    ) => {
      const find = async () =>
        (await attributes.list(staff, brandId, { page: 1, pageSize: 200 })).items.find(
          (a) => a.key === key,
        );
      const found = await find();
      if (!found) {
        const body = createAttributeBody.parse({
          key,
          kind,
          translations: en(label),
          values: values.map((v, sortOrder) => ({
            key: v.key,
            colorHex: v.colorHex,
            sortOrder,
            translations: en(v.label),
          })),
        });
        await attributes.create(staff, brandId, body);
      }
      const attribute = found ?? (await find());
      if (!attribute) throw new Error(`Attribute ${key} was not created`);
      return {
        id: attribute.id,
        values: new Map(attribute.values.map((v) => [v.key, v.id])),
      };
    };

    const stems = await ensureAttribute(
      'stems',
      'NUMBER',
      'Number of stems',
      [...stemValues].sort((a, b) => Number(a) - Number(b)).map((v) => ({ key: v, label: v })),
    );
    const size = sizeValues.size
      ? await ensureAttribute(
          'size',
          'TEXT',
          'Size',
          [...sizeValues].map(([key, value]) => ({
            key,
            label: value.replace(/\{.*?\}/g, '').trim(),
          })),
        )
      : null;
    const colour = await ensureAttribute(
      'colour',
      'COLOR',
      'Colour',
      Object.entries(COLOURS).map(([key, c]) => ({ key, label: c.label, colorHex: c.hex })),
    );

    // Balloons and cards become add-ons of every bouquet, one item per priced size.
    const addonItems = (kind: 'balloon' | 'card') =>
      parents
        .filter((p) => kindOf(p) === kind && p['Published'] === '1')
        .flatMap((p) => {
          const options = children(p).length ? children(p) : [p];
          return options.flatMap((option) => {
            const delta = toMinorUnits(option['Regular price'] ?? '');
            if (delta === null) return [];
            const pieces = attributesOf(option)[0]?.values[0];
            const suffix = options.length > 1 && pieces ? ` (${pieces})` : '';
            const label = `${cleanName(p['Name'] ?? '')}${suffix}`;
            return [
              {
                kind: 'INLINE' as const,
                key: slugify(label).slice(0, 60).replace(/-+$/, ''),
                translations: en(label),
                prices: [{ marketId, currency: CURRENCY, delta }],
              },
            ];
          });
        })
        .map((item, sortOrder) => ({ ...item, sortOrder }));
    const groups = [
      { key: 'balloons', translations: en('Add balloons'), items: addonItems('balloon') },
      { key: 'cards', translations: en('Add a card'), items: addonItems('card'), sortOrder: 1 },
    ].filter((g) => g.items.length > 0);

    // Balloons and cards are sets of the extras library, shown on every product (admin can narrow
    // that to categories later); a set already in the library is left as the owner edited it.
    const library = (await extras.list(staff, brandId)) as { groups: Array<{ key: string }> };
    for (const group of groups) {
      if (library.groups.some((l) => l.key === group.key)) continue;
      const made = (await extras.create(
        staff,
        brandId,
        extrasGroupBody.parse({ ...group, browsable: false }),
      )) as { id: string };
      await extras.putAssignments(staff, brandId, made.id, {
        assignments: [
          { scope: 'BRAND', effect: 'SHOW', sortOrder: 0, startsAt: null, endsAt: null },
        ],
      });
    }

    const takenSlugs = new Set(existing.slugs);
    const report = [
      ['Product', 'Status here', 'Suggested colours (please check)', 'Notes']
        .map(csvCell)
        .join(','),
    ];
    const counts = { published: 0, draft: 0, skipped: 0 };

    for (const source of flowers) {
      const code = `MF-${source['ID']}`;
      if (existing.skus.some((sku) => sku === code || sku.startsWith(`${code}-`))) {
        counts.skipped++;
        continue;
      }
      const name = cleanName(source['Name'] ?? '');
      let slug = slugify(name);
      for (let n = 2; takenSlugs.has(slug); n++) slug = `${slugify(name)}-${n}`;
      takenSlugs.add(slug);

      const sizes = children(source);
      const variable = source['Type'] === 'variable' && sizes.length > 0;
      const notes: string[] = [];
      if (slug !== slugify(name)) notes.push('Same name as another product');

      const product = await products.create(
        staff,
        brandId,
        createProductBody.parse({
          type: variable ? 'VARIABLE' : 'SIMPLE',
          sku: variable ? null : code,
          translations: [
            {
              language: 'en',
              name,
              slug,
              shortDescription: plainText(source['Short description'] ?? '').slice(0, 500) || null,
              description: plainText(source['Description'] ?? '').slice(0, 20_000) || null,
            },
          ],
        }),
      );

      const plan = planCategories(source['Categories'] ?? '');
      const categoryIds: string[] = [];
      let primaryCategoryId: string | null = null;
      for (const path of plan.categories) {
        let parentId: string | null = null;
        for (const part of path) parentId = await term('categories', part, parentId);
        if (parentId) categoryIds.push(parentId);
        if (parentId && path[0] === 'Flowers' && path.length > 1) primaryCategoryId = parentId;
      }
      const collectionIds: string[] = [];
      for (const c of plan.collections) collectionIds.push(await term('collections', c, null));
      await products.putTaxonomy(staff, brandId, product.id, {
        primaryCategoryId: primaryCategoryId ?? categoryIds[0] ?? null,
        categoryIds,
        collectionIds,
        tagIds: [],
      });

      // The size each WooCommerce variation sells, and its price.
      const priceBySize = new Map<string, number>();
      for (const option of sizes) {
        const value = attributesOf(option)[0]?.values[0];
        const price = toMinorUnits(option['Regular price'] ?? '');
        if (value && price !== null) priceBySize.set(sizeKey(value), price);
      }
      const offered = sizes.flatMap((o) => attributesOf(o)[0]?.values[0] ?? []).map(sizeKey);
      const driver = offered.some((k) => stems.values.has(k)) ? stems : size;
      const driverIds = [...new Set(offered)].flatMap((k) => driver?.values.get(k) ?? []);

      const colours = suggestColours(source);
      const productAttributes = [
        ...(variable && driver && driverIds.length
          ? [{ attributeId: driver.id, drivesVariations: true, valueIds: driverIds }]
          : []),
        ...(colours.length
          ? [
              {
                attributeId: colour.id,
                valueIds: colours.flatMap((c) => colour.values.get(c) ?? []),
                sortOrder: 1,
              },
            ]
          : []),
      ];
      await variations.putAttributes(
        staff,
        brandId,
        product.id,
        productAttributesBody.parse({ attributes: productAttributes }),
      );

      const prices: {
        marketId: string;
        currency: string;
        regular: number;
        variationId?: string;
      }[] = [];
      let complete = true;
      if (variable && driverIds.length) {
        await variations.generate(
          staff,
          brandId,
          product.id,
          generateVariationsBody.parse({ skuPrefix: code }),
        );
        const created = await withScope(prisma.client, { brandIds: [brandId] }, (tx) =>
          tx.variation.findMany({
            where: { productId: product.id, deletedAt: null },
            select: { id: true, sku: true },
          }),
        );
        for (const v of created) {
          const regular = priceBySize.get(v.sku.slice(code.length + 1).toLowerCase());
          if (regular === undefined) complete = false;
          else prices.push({ marketId, currency: CURRENCY, regular, variationId: v.id });
        }
      } else {
        const regular = toMinorUnits(source['Regular price'] ?? '');
        if (regular === null || variable) complete = false;
        else prices.push({ marketId, currency: CURRENCY, regular });
      }
      if (prices.length) {
        await pricing.put(staff, brandId, product.id, putPricesBody.parse({ prices }));
      }
      if (!complete) notes.push('Price missing');

      await products.putAvailability(staff, brandId, product.id, {
        marketIds: [marketId],
        branchIds: [],
      });

      const publish = source['Published'] === '1' && complete;
      if (publish) await products.setStatus(staff, brandId, product.id, 'publish');
      counts[publish ? 'published' : 'draft']++;
      report.push(
        [
          name,
          publish ? 'Published' : 'Draft',
          colours.map((c) => COLOURS[c].label).join(' + '),
          notes.join('; '),
        ]
          .map(csvCell)
          .join(','),
      );
    }

    if (review && report.length > 1) await writeFile(review, `\uFEFF${report.join('\r\n')}\r\n`);
    process.stdout.write(
      `Imported ${counts.published} published and ${counts.draft} draft products; ` +
        `skipped ${counts.skipped}. Add-ons: ${groups.map((g) => `${g.items.length} ${g.key}`).join(', ')}\n`,
    );
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
  process.exit(1);
});
