import { Injectable } from '@nestjs/common';
import type { Tx } from './catalog-common';

/**
 * Which extras a product offers (Phase 8 extras library). One place decides, and both the public
 * catalog and the pricing engine use it, so what a shopper is shown is exactly what they may buy.
 *
 * A product offers, in this order:
 *  1. its own private groups and shared groups assigned to it,
 *  2. shared groups assigned to one of its collections or categories (a category reaches its
 *     sub-categories too),
 *  3. shared groups assigned to the whole brand,
 *  4. shared groups marked browsable that are assigned nowhere near it ("browse"): the shopper may
 *     add them, but they are never required.
 * A HIDE assignment removes a group; the more specific reach wins, and HIDE wins a tie.
 */
export type ExtrasLevel = 'PRODUCT' | 'COLLECTION' | 'CATEGORY' | 'BRAND' | 'BROWSE';

/** Lower comes first in the pop-up. */
const LEVEL_RANK: Record<ExtrasLevel, number> = {
  PRODUCT: 0,
  COLLECTION: 1,
  CATEGORY: 1,
  BRAND: 2,
  BROWSE: 3,
};
/** Higher is the more specific reach, which wins when a group is both shown and hidden. */
const SPECIFICITY: Record<Exclude<ExtrasLevel, 'BROWSE'>, number> = {
  PRODUCT: 3,
  COLLECTION: 2,
  CATEGORY: 2,
  BRAND: 1,
};

export interface PlacedGroup {
  groupId: string;
  level: ExtrasLevel;
  /** False for "browse" groups: offered on this product, but not assigned to it. */
  matched: boolean;
}

export interface SharedGroupRow {
  id: string;
  key: string;
  sortOrder: number;
  browsable: boolean;
}

export interface AssignmentRow {
  groupId: string;
  scope: 'BRAND' | 'CATEGORY' | 'COLLECTION' | 'PRODUCT';
  categoryId: string | null;
  collectionId: string | null;
  productId: string | null;
  effect: 'SHOW' | 'HIDE';
  sortOrder: number;
}

export interface ProductReach {
  id: string;
  /** The categories of the product and all their ancestors. */
  categoryIds: ReadonlySet<string>;
  collectionIds: ReadonlySet<string>;
  privateGroups: Array<{ id: string; key: string; sortOrder: number }>;
}

const reaches = (a: AssignmentRow, p: ProductReach) =>
  a.scope === 'BRAND' ||
  (a.scope === 'PRODUCT' && a.productId === p.id) ||
  (a.scope === 'CATEGORY' && a.categoryId !== null && p.categoryIds.has(a.categoryId)) ||
  (a.scope === 'COLLECTION' && a.collectionId !== null && p.collectionIds.has(a.collectionId));

/** Pure: decides the placement for one product. `assignments` are the ones in effect now. */
export function placeGroups(
  product: ProductReach,
  shared: readonly SharedGroupRow[],
  assignments: readonly AssignmentRow[],
): PlacedGroup[] {
  const placed: Array<PlacedGroup & { order: [number, number, number, string] }> = [];
  for (const g of product.privateGroups) {
    placed.push({
      groupId: g.id,
      level: 'PRODUCT',
      matched: true,
      order: [LEVEL_RANK.PRODUCT, -1, g.sortOrder, g.key],
    });
  }
  for (const group of shared) {
    const mine = assignments.filter((a) => a.groupId === group.id && reaches(a, product));
    // The most specific reach decides; hiding wins a tie.
    let best: AssignmentRow | undefined;
    for (const a of mine) {
      const spec = SPECIFICITY[a.scope];
      const bestSpec = best ? SPECIFICITY[best.scope] : -1;
      if (
        spec > bestSpec ||
        (spec === bestSpec && a.effect === 'HIDE' && best?.effect !== 'HIDE')
      ) {
        best = a;
      }
    }
    if (best?.effect === 'HIDE') continue;
    if (best) {
      const level: ExtrasLevel = best.scope;
      placed.push({
        groupId: group.id,
        level,
        matched: true,
        order: [LEVEL_RANK[level], best.sortOrder, group.sortOrder, group.key],
      });
    } else if (group.browsable) {
      placed.push({
        groupId: group.id,
        level: 'BROWSE',
        matched: false,
        order: [LEVEL_RANK.BROWSE, 0, group.sortOrder, group.key],
      });
    }
  }
  placed.sort(
    (a, b) =>
      a.order[0] - b.order[0] ||
      a.order[1] - b.order[1] ||
      a.order[2] - b.order[2] ||
      a.order[3].localeCompare(b.order[3]),
  );
  return placed.map(({ groupId, level, matched }) => ({ groupId, level, matched }));
}

@Injectable()
export class AddonResolver {
  /** Placement for each product, from the database. `at` is when assignments must be in effect. */
  async resolve(
    tx: Tx,
    brandId: string,
    productIds: readonly string[],
    at: Date = new Date(),
  ): Promise<Map<string, PlacedGroup[]>> {
    const out = new Map<string, PlacedGroup[]>();
    if (productIds.length === 0) return out;
    const [privateGroups, shared, assignments, categories, productCategories, productCollections] =
      await Promise.all([
        tx.addonGroup.findMany({
          where: { brandId, productId: { in: [...productIds] }, active: true },
          select: { id: true, key: true, sortOrder: true, productId: true },
        }),
        tx.addonGroup.findMany({
          where: { brandId, productId: null, active: true },
          select: { id: true, key: true, sortOrder: true, browsable: true },
        }),
        tx.addonAssignment.findMany({
          where: {
            brandId,
            AND: [
              { OR: [{ startsAt: null }, { startsAt: { lte: at } }] },
              { OR: [{ endsAt: null }, { endsAt: { gt: at } }] },
            ],
          },
          select: {
            addonGroupId: true,
            scope: true,
            categoryId: true,
            collectionId: true,
            productId: true,
            effect: true,
            sortOrder: true,
          },
        }),
        tx.category.findMany({
          where: { brandId, deletedAt: null },
          select: { id: true, parentId: true },
        }),
        tx.productCategory.findMany({
          where: { brandId, productId: { in: [...productIds] } },
          select: { productId: true, categoryId: true },
        }),
        tx.productCollection.findMany({
          where: { brandId, productId: { in: [...productIds] } },
          select: { productId: true, collectionId: true },
        }),
      ]);
    const parent = new Map(categories.map((c) => [c.id, c.parentId]));
    const withAncestors = (id: string) => {
      const ids = new Set<string>();
      for (let at = id as string | null | undefined; at && !ids.has(at); at = parent.get(at)) {
        ids.add(at);
      }
      return ids;
    };
    const rows: AssignmentRow[] = assignments.map((a) => ({
      groupId: a.addonGroupId,
      scope: a.scope,
      categoryId: a.categoryId,
      collectionId: a.collectionId,
      productId: a.productId,
      effect: a.effect,
      sortOrder: a.sortOrder,
    }));
    for (const id of productIds) {
      const categoryIds = new Set<string>();
      for (const pc of productCategories) {
        if (pc.productId === id) for (const a of withAncestors(pc.categoryId)) categoryIds.add(a);
      }
      out.set(
        id,
        placeGroups(
          {
            id,
            categoryIds,
            collectionIds: new Set(
              productCollections.filter((c) => c.productId === id).map((c) => c.collectionId),
            ),
            privateGroups: privateGroups.filter((g) => g.productId === id),
          },
          shared,
          rows,
        ),
      );
    }
    return out;
  }
}
