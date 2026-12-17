import { Injectable } from '@nestjs/common';
import { z } from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { type AdminActor, notFound } from '../admin/admin-common';
import {
  AddonsService,
  type PutBody,
  type SharedGroupFlags,
  putAddonsBody,
  validateAddons,
  writeAddonGroup,
} from './addons.service';
import { AddonResolver } from './addon-resolver';
import { CatalogAccess, type Tx, mapCatalogError } from './catalog-common';

interface PreviewItem {
  mediaAssetId: string | null;
  addonProductId: string | null;
  addonVariationId: string | null;
  translations: Array<{ language: string; label: string }>;
}
type PhotoOf = (i: PreviewItem) => string | null;

/** A choice's photo: its own, else its variation's, else its product's main photo. */
async function photoFinder(tx: Tx, items: PreviewItem[]): Promise<PhotoOf> {
  const productIds = [
    ...new Set(items.flatMap((i) => (i.addonProductId ? [i.addonProductId] : []))),
  ];
  const variationIds = [
    ...new Set(items.flatMap((i) => (i.addonVariationId ? [i.addonVariationId] : []))),
  ];
  const [media, variations] = await Promise.all([
    productIds.length
      ? tx.productMedia.findMany({
          where: { productId: { in: productIds } },
          orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
          select: { productId: true, mediaAssetId: true },
        })
      : [],
    variationIds.length
      ? tx.variation.findMany({
          where: { id: { in: variationIds } },
          select: { id: true, mediaAssetId: true },
        })
      : [],
  ]);
  return (i) =>
    i.mediaAssetId ??
    (i.addonVariationId
      ? variations.find((v) => v.id === i.addonVariationId)?.mediaAssetId
      : null) ??
    (i.addonProductId ? media.find((m) => m.productId === i.addonProductId)?.mediaAssetId : null) ??
    null;
}

/** The first few choices of a set, for small photo tiles. */
const previewOf = (items: PreviewItem[], photo: PhotoOf) =>
  items.slice(0, 4).map((i) => ({
    label: i.translations.find((t) => t.language === 'en')?.label ?? i.translations[0]?.label ?? '',
    mediaAssetId: photo(i),
  }));

const invalid = (code: string, message: string) => new ApiException(422, code, message);

const groupBody = putAddonsBody.shape.groups.element.extend({
  /** A shared group can be switched off without losing where it is assigned. */
  active: z.boolean().default(true),
  /** Also offered, optionally, on products it is not assigned to. */
  browsable: z.boolean().default(false),
});
export const extrasGroupBody = groupBody;
export type ExtrasGroupBody = z.infer<typeof groupBody>;

const assignmentBody = z.object({
  scope: z.enum(['BRAND', 'CATEGORY', 'COLLECTION', 'PRODUCT']),
  /** The category, collection or product; absent for the whole brand. */
  targetId: z.string().uuid().optional(),
  effect: z.enum(['SHOW', 'HIDE']).default('SHOW'),
  sortOrder: z.number().int().min(0).max(100_000).default(0),
  startsAt: z.string().datetime({ offset: true }).nullable().default(null),
  endsAt: z.string().datetime({ offset: true }).nullable().default(null),
});
export const putAssignmentsBody = z.object({ assignments: z.array(assignmentBody).max(200) });
type AssignmentBody = z.infer<typeof assignmentBody>;

/** `ids=a,b,c`: up to 100 product ids. */
export const productCardsQuery = z.object({
  ids: z
    .string()
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(z.string().uuid()).max(100)),
});

export const setActiveBody = z.object({ active: z.boolean() });

export const productOverridesBody = z.object({
  show: z.array(z.string().uuid()).max(100).default([]),
  hide: z.array(z.string().uuid()).max(100).default([]),
});

const include = {
  translations: { select: { language: true, label: true } },
  items: {
    orderBy: [{ sortOrder: 'asc' as const }, { id: 'asc' as const }],
    include: {
      translations: { select: { language: true, label: true } },
      prices: { orderBy: [{ marketId: 'asc' as const }, { currencyCode: 'asc' as const }] },
    },
  },
  assignments: {
    orderBy: [{ scope: 'asc' as const }, { sortOrder: 'asc' as const }, { id: 'asc' as const }],
  },
};

const nameOf = (rows: Array<{ language: string; name: string }>) =>
  (rows.find((r) => r.language === 'en') ?? rows[0])?.name ?? '';
const labelOf = (rows: Array<{ language: string; label: string }>) =>
  (rows.find((r) => r.language === 'en') ?? rows[0])?.label ?? '';

/** The extras library: reusable groups, and where each one is offered. */
@Injectable()
export class ExtrasService {
  constructor(
    private readonly access: CatalogAccess,
    private readonly addons: AddonsService,
  ) {}

  list(actor: AdminActor, brandId: string) {
    return this.access.run(actor, brandId, 'products.view', async (tx) => {
      const groups = await tx.addonGroup.findMany({
        where: { brandId, productId: null },
        include,
        orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }],
      });
      const names = await this.targetNames(
        tx,
        brandId,
        groups.flatMap((g) => g.assignments),
      );
      const photo = await photoFinder(
        tx,
        groups.flatMap((g) => g.items),
      );
      return {
        groups: groups.map((g) => ({
          id: g.id,
          key: g.key,
          label: labelOf(g.translations),
          active: g.active,
          browsable: g.browsable,
          itemCount: g.items.length,
          photos: g.items.filter((i) => photo(i)).length,
          /** The first few choices, for the thumbnails of the list. */
          preview: previewOf(g.items, photo),
          appliesTo: g.assignments.map((a) => this.assignmentView(a, names)),
        })),
      };
    });
  }

  get(actor: AdminActor, brandId: string, id: string) {
    return this.access.run(actor, brandId, 'products.view', async (tx) =>
      this.describe(tx, brandId, id),
    );
  }

  async create(actor: AdminActor, brandId: string, body: ExtrasGroupBody) {
    validateAddons({ groups: [body] });
    try {
      return await this.access.run(actor, brandId, 'products.edit', async (tx) => {
        await this.addons.assertReferences(tx, brandId, null, { groups: [body] });
        await this.assertPictures(tx, brandId, body);
        if (body.items.some((i) => i.prices.length > 0)) {
          this.access.require(actor, brandId, 'pricing.edit');
        }
        const taken = await tx.addonGroup.findFirst({
          where: { brandId, productId: null, key: body.key },
          select: { id: true },
        });
        if (taken) throw invalid('ADDON_CONFLICT', 'An extras group with this key already exists');
        const id = await writeAddonGroup(tx, brandId, null, body, undefined, this.flags(body));
        const after = await this.describe(tx, brandId, id);
        await this.access.record(
          tx,
          actor,
          brandId,
          'extras.group.create',
          'addon_group',
          id,
          null,
          after,
        );
        return after;
      });
    } catch (err) {
      throw mapCatalogError(err, 'ADDON_CONFLICT', 'An extras key is already used');
    }
  }

  async update(actor: AdminActor, brandId: string, id: string, body: ExtrasGroupBody) {
    validateAddons({ groups: [body] });
    try {
      return await this.access.run(actor, brandId, 'products.edit', async (tx) => {
        const before = await this.describe(tx, brandId, id);
        const found = await tx.addonGroup.findFirst({
          where: { id, brandId, productId: null },
          include: { items: true },
        });
        if (!found) throw notFound('Extras group');
        if (found.key !== body.key) {
          throw invalid('ADDON_KEY_LOCKED', 'The key of an extras group cannot change');
        }
        await this.addons.assertReferences(tx, brandId, null, { groups: [body] });
        await this.assertPictures(tx, brandId, body);
        const fingerprint = (
          rows: Array<{
            id: string;
            prices: Array<{ marketId: string; currency: string; delta: number }>;
          }>,
        ) =>
          rows
            .flatMap((r) => r.prices.map((p) => `${r.id}|${p.marketId}|${p.currency}|${p.delta}`))
            .sort()
            .join(';');
        const incoming = body.items.map((i) => ({
          id: i.kind === 'INLINE' ? `i:${i.key}` : `p:${i.productId}:${i.variationId ?? ''}`,
          prices: i.prices,
        }));
        const current = before.items.map((i) => ({ id: i.identity, prices: i.prices }));
        if (fingerprint(incoming) !== fingerprint(current)) {
          this.access.require(actor, brandId, 'pricing.edit');
        }
        await writeAddonGroup(tx, brandId, null, body, found, this.flags(body));
        const after = await this.describe(tx, brandId, id);
        await this.access.record(
          tx,
          actor,
          brandId,
          'extras.group.update',
          'addon_group',
          id,
          before,
          after,
        );
        return after;
      });
    } catch (err) {
      throw mapCatalogError(err, 'ADDON_CONFLICT', 'An extras key is already used');
    }
  }

  async putAssignments(
    actor: AdminActor,
    brandId: string,
    id: string,
    body: z.infer<typeof putAssignmentsBody>,
  ) {
    for (const a of body.assignments) this.checkAssignment(a);
    return this.access.run(actor, brandId, 'products.edit', async (tx) => {
      const before = await this.describe(tx, brandId, id);
      await this.assertTargets(tx, brandId, body.assignments);
      await tx.addonAssignment.deleteMany({ where: { addonGroupId: id, brandId } });
      await tx.addonAssignment.createMany({
        data: body.assignments.map((a) => this.assignmentRow(brandId, id, a)),
      });
      const after = await this.describe(tx, brandId, id);
      await this.access.record(
        tx,
        actor,
        brandId,
        'extras.group.assign',
        'addon_group',
        id,
        before,
        after,
      );
      return after;
    });
  }

  /** Switches a set on or off from the list, without sending the whole set. */
  async setActive(actor: AdminActor, brandId: string, id: string, active: boolean) {
    return this.access.run(actor, brandId, 'products.edit', async (tx) => {
      const before = await this.describe(tx, brandId, id);
      await tx.addonGroup.update({ where: { id }, data: { active } });
      const after = await this.describe(tx, brandId, id);
      await this.access.record(
        tx,
        actor,
        brandId,
        'extras.group.toggle',
        'addon_group',
        id,
        before,
        after,
      );
      return after;
    });
  }

  async remove(actor: AdminActor, brandId: string, id: string) {
    try {
      return await this.access.run(actor, brandId, 'products.edit', async (tx) => {
        const before = await this.describe(tx, brandId, id);
        await tx.addonGroup.delete({ where: { id } });
        await this.access.record(
          tx,
          actor,
          brandId,
          'extras.group.delete',
          'addon_group',
          id,
          before,
          null,
        );
        return { deleted: true };
      });
    } catch (err) {
      throw mapCatalogError(
        err,
        'ADDON_IN_USE',
        'Carts or orders still use this group: switch it off instead of deleting it',
      );
    }
  }

  /**
   * What the admin needs to show products as extras: name, photo, and each variation with its
   * label and prices, so staff pick "21 stems, AED 345" instead of a bare SKU.
   */
  productCards(actor: AdminActor, brandId: string, ids: string[]) {
    return this.access.run(actor, brandId, 'products.view', async (tx) => {
      const products = await tx.product.findMany({
        where: { id: { in: ids }, brandId, deletedAt: null },
        select: { id: true, type: true, translations: { select: { language: true, name: true } } },
      });
      const found = products.map((p) => p.id);
      const [media, variations] = await Promise.all([
        tx.productMedia.findMany({
          where: { productId: { in: found } },
          orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
          select: { productId: true, mediaAssetId: true },
        }),
        tx.variation.findMany({
          where: { productId: { in: found }, active: true, deletedAt: null },
          orderBy: [{ sortOrder: 'asc' }, { sku: 'asc' }],
          select: {
            id: true,
            productId: true,
            sku: true,
            mediaAssetId: true,
            VariationValueVariationRel0: { select: { attributeValueId: true } },
          },
        }),
      ]);
      const valueIds = [
        ...new Set(
          variations.flatMap((v) => v.VariationValueVariationRel0.map((x) => x.attributeValueId)),
        ),
      ];
      const [labels, prices] = await Promise.all([
        tx.attributeValueTranslation.findMany({
          where: { attributeValueId: { in: valueIds }, language: 'en' },
          select: { attributeValueId: true, label: true },
        }),
        tx.marketPrice.findMany({
          where: {
            OR: [
              { productId: { in: found } },
              { variationId: { in: variations.map((v) => v.id) } },
            ],
          },
          select: {
            productId: true,
            variationId: true,
            marketId: true,
            currencyCode: true,
            regularMinor: true,
          },
        }),
      ]);
      const label = new Map(labels.map((l) => [l.attributeValueId, l.label]));
      const priceOf = (rows: typeof prices) =>
        rows.map((r) => ({
          marketId: r.marketId,
          currency: r.currencyCode,
          amount: r.regularMinor,
        }));
      return {
        products: products.map((p) => ({
          id: p.id,
          type: p.type,
          name:
            p.translations.find((t) => t.language === 'en')?.name ?? p.translations[0]?.name ?? '',
          imageId: media.find((m) => m.productId === p.id)?.mediaAssetId ?? null,
          prices: priceOf(prices.filter((r) => r.productId === p.id)),
          variations: variations
            .filter((v) => v.productId === p.id)
            .map((v) => ({
              id: v.id,
              label:
                v.VariationValueVariationRel0.map((x) => label.get(x.attributeValueId) ?? '')
                  .filter(Boolean)
                  .join(' / ') || v.sku,
              imageId: v.mediaAssetId,
              prices: priceOf(prices.filter((r) => r.variationId === v.id)),
            })),
        })),
      };
    });
  }

  /** What one product offers and why, for the product's own screen. */
  forProduct(actor: AdminActor, brandId: string, productId: string) {
    return this.access.run(actor, brandId, 'products.view', async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, brandId, deletedAt: null },
        select: { id: true },
      });
      if (!product) throw notFound('Product');
      const placed =
        (await new AddonResolver().resolve(tx, brandId, [productId])).get(productId) ?? [];
      const direct = await tx.addonAssignment.findMany({
        where: { brandId, productId, scope: 'PRODUCT' },
        select: { addonGroupId: true, effect: true },
      });
      const library = await tx.addonGroup.findMany({
        where: { brandId, productId: null },
        include: {
          translations: true,
          items: {
            orderBy: { sortOrder: 'asc' },
            select: {
              id: true,
              mediaAssetId: true,
              addonProductId: true,
              addonVariationId: true,
              translations: true,
            },
          },
        },
        orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }],
      });
      const photo = await photoFinder(
        tx,
        library.flatMap((g) => g.items),
      );
      const level = new Map(placed.map((p) => [p.groupId, p]));
      return {
        offered: placed.flatMap((p) => {
          const g = library.find((l) => l.id === p.groupId);
          return g
            ? [
                {
                  id: g.id,
                  label: labelOf(g.translations),
                  level: p.level,
                  matched: p.matched,
                  itemCount: g.items.length,
                  preview: previewOf(g.items, photo),
                },
              ]
            : [];
        }),
        hiddenHere: direct.filter((d) => d.effect === 'HIDE').map((d) => d.addonGroupId),
        shownHere: direct.filter((d) => d.effect === 'SHOW').map((d) => d.addonGroupId),
        library: library.map((g) => ({
          id: g.id,
          label: labelOf(g.translations),
          active: g.active,
          offered: level.has(g.id),
          itemCount: g.items.length,
          preview: previewOf(g.items, photo),
        })),
      };
    });
  }

  /** Sets the groups this product shows or hides by itself, leaving its other assignments alone. */
  async putOverrides(
    actor: AdminActor,
    brandId: string,
    productId: string,
    body: z.infer<typeof productOverridesBody>,
  ) {
    if (body.show.some((id) => body.hide.includes(id))) {
      throw invalid('ASSIGNMENT_INVALID', 'A group cannot be both shown and hidden');
    }
    await this.access.run(actor, brandId, 'products.edit', async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, brandId, deletedAt: null },
        select: { id: true },
      });
      if (!product) throw notFound('Product');
      const ids = [...body.show, ...body.hide];
      const groups = await tx.addonGroup.count({
        where: { id: { in: ids }, brandId, productId: null },
      });
      if (groups !== new Set(ids).size) throw notFound('Extras group');
      await tx.addonAssignment.deleteMany({ where: { brandId, productId, scope: 'PRODUCT' } });
      await tx.addonAssignment.createMany({
        data: [
          ...body.show.map((g) => ({ effect: 'SHOW' as const, g })),
          ...body.hide.map((g) => ({ effect: 'HIDE' as const, g })),
        ].map(({ effect, g }) => ({
          brandId,
          addonGroupId: g,
          scope: 'PRODUCT' as const,
          productId,
          effect,
        })),
      });
      await this.access.record(
        tx,
        actor,
        brandId,
        'product.extras.override',
        'product',
        productId,
        null,
        body,
      );
    });
    return this.forProduct(actor, brandId, productId);
  }

  // ---------------------------------------------------------------------------------------------

  private flags(body: ExtrasGroupBody): SharedGroupFlags {
    return { active: body.active, browsable: body.browsable };
  }

  private checkAssignment(a: AssignmentBody) {
    if ((a.scope === 'BRAND') === (a.targetId !== undefined)) {
      throw invalid(
        'ASSIGNMENT_INVALID',
        a.scope === 'BRAND'
          ? 'A brand-wide assignment has no target'
          : 'Choose the category, collection or product',
      );
    }
    if (a.startsAt && a.endsAt && new Date(a.endsAt) <= new Date(a.startsAt)) {
      throw invalid('ASSIGNMENT_INVALID', 'The end date must be after the start date');
    }
  }

  private assignmentRow(brandId: string, groupId: string, a: AssignmentBody) {
    return {
      brandId,
      addonGroupId: groupId,
      scope: a.scope,
      categoryId: a.scope === 'CATEGORY' ? a.targetId : null,
      collectionId: a.scope === 'COLLECTION' ? a.targetId : null,
      productId: a.scope === 'PRODUCT' ? a.targetId : null,
      effect: a.effect,
      sortOrder: a.sortOrder,
      startsAt: a.startsAt ? new Date(a.startsAt) : null,
      endsAt: a.endsAt ? new Date(a.endsAt) : null,
    };
  }

  private async assertTargets(tx: Tx, brandId: string, rows: AssignmentBody[]) {
    const ids = (scope: AssignmentBody['scope']) => [
      ...new Set(rows.flatMap((a) => (a.scope === scope && a.targetId ? [a.targetId] : []))),
    ];
    const [categories, collections, products] = [
      ids('CATEGORY'),
      ids('COLLECTION'),
      ids('PRODUCT'),
    ];
    const found = await Promise.all([
      categories.length
        ? tx.category.count({ where: { brandId, id: { in: categories }, deletedAt: null } })
        : 0,
      collections.length
        ? tx.collection.count({ where: { brandId, id: { in: collections }, deletedAt: null } })
        : 0,
      products.length
        ? tx.product.count({ where: { brandId, id: { in: products }, deletedAt: null } })
        : 0,
    ]);
    if (
      found[0] !== categories.length ||
      found[1] !== collections.length ||
      found[2] !== products.length
    ) {
      throw invalid(
        'ASSIGNMENT_TARGET_NOT_FOUND',
        'An assignment points at something that is not in this brand',
      );
    }
  }

  private async assertPictures(tx: Tx, brandId: string, body: ExtrasGroupBody) {
    const ids = [...new Set(body.items.flatMap((i) => (i.mediaAssetId ? [i.mediaAssetId] : [])))];
    if (ids.length === 0) return;
    const found = await tx.mediaAsset.count({ where: { brandId, id: { in: ids } } });
    if (found !== ids.length)
      throw invalid('MEDIA_NOT_FOUND', 'A picture does not belong to this brand');
  }

  private async targetNames(
    tx: Tx,
    brandId: string,
    rows: Array<{
      categoryId: string | null;
      collectionId: string | null;
      productId: string | null;
    }>,
  ) {
    const pick = (key: 'categoryId' | 'collectionId' | 'productId') => [
      ...new Set(rows.flatMap((r) => (r[key] ? [r[key] as string] : []))),
    ];
    const [cats, cols, prods] = await Promise.all([
      tx.categoryTranslation.findMany({
        where: { brandId, categoryId: { in: pick('categoryId') } },
        select: { categoryId: true, language: true, name: true },
      }),
      tx.collectionTranslation.findMany({
        where: { brandId, collectionId: { in: pick('collectionId') } },
        select: { collectionId: true, language: true, name: true },
      }),
      tx.productTranslation.findMany({
        where: { brandId, productId: { in: pick('productId') } },
        select: { productId: true, language: true, name: true },
      }),
    ]);
    const group = <T extends { language: string; name: string }>(
      list: T[],
      key: (t: T) => string,
    ) => {
      const map = new Map<string, T[]>();
      for (const t of list) map.set(key(t), [...(map.get(key(t)) ?? []), t]);
      return (id: string) => nameOf(map.get(id) ?? []);
    };
    return {
      category: group(cats, (t) => t.categoryId),
      collection: group(cols, (t) => t.collectionId),
      product: group(prods, (t) => t.productId),
    };
  }

  private assignmentView(
    a: {
      id: string;
      scope: string;
      categoryId: string | null;
      collectionId: string | null;
      productId: string | null;
      effect: string;
      sortOrder: number;
      startsAt: Date | null;
      endsAt: Date | null;
    },
    names: Awaited<ReturnType<ExtrasService['targetNames']>>,
  ) {
    const targetId = a.categoryId ?? a.collectionId ?? a.productId;
    return {
      id: a.id,
      scope: a.scope,
      targetId,
      targetName: a.categoryId
        ? names.category(a.categoryId)
        : a.collectionId
          ? names.collection(a.collectionId)
          : a.productId
            ? names.product(a.productId)
            : '',
      effect: a.effect,
      sortOrder: a.sortOrder,
      startsAt: a.startsAt?.toISOString() ?? null,
      endsAt: a.endsAt?.toISOString() ?? null,
    };
  }

  private async describe(tx: Tx, brandId: string, id: string) {
    const g = await tx.addonGroup.findFirst({
      where: { id, brandId, productId: null },
      include,
    });
    if (!g) throw notFound('Extras group');
    const names = await this.targetNames(tx, brandId, g.assignments);
    return {
      id: g.id,
      key: g.key,
      required: g.required,
      minSelect: g.minSelect,
      maxSelect: g.maxSelect,
      sortOrder: g.sortOrder,
      active: g.active,
      browsable: g.browsable,
      translations: g.translations,
      items: g.items.map((i) => ({
        id: i.id,
        identity:
          i.kind === 'INLINE' ? `i:${i.key}` : `p:${i.addonProductId}:${i.addonVariationId ?? ''}`,
        kind: i.kind,
        key: i.key,
        productId: i.addonProductId,
        variationId: i.addonVariationId,
        mediaAssetId: i.mediaAssetId,
        maxQuantity: i.maxQuantity,
        sortOrder: i.sortOrder,
        translations: i.translations,
        prices: i.prices.map((p) => ({
          marketId: p.marketId,
          currency: p.currencyCode,
          delta: p.deltaMinor,
        })),
      })),
      assignments: g.assignments.map((a) => this.assignmentView(a, names)),
    };
  }
}

export type { PutBody };
