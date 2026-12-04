import type { ContentLink, MenuItem, PageSection } from '@matilda/validation';
import type { ApiFieldError } from '@matilda/types';
import type { Tx } from '../admin/brand-access';
import { richTextErrors } from './rich-text';

type Target = 'MEDIA' | 'BANNER' | 'PRODUCT' | 'CATEGORY' | 'COLLECTION' | 'PAGE';

export interface Reference {
  target: Target;
  id: string;
  path: string;
}

const MISSING: Record<Target, string> = {
  MEDIA: 'Choose an image of this brand.',
  BANNER: 'Choose a banner of this brand that fits the market of the page.',
  PRODUCT: 'Choose a product of this brand.',
  CATEGORY: 'Choose a category of this brand.',
  COLLECTION: 'Choose a collection of this brand.',
  PAGE: 'Choose a page of this brand that is not archived.',
};

export function linkReferences(link: ContentLink | null | undefined, path: string): Reference[] {
  if (!link || link.kind === 'PATH' || link.kind === 'EXTERNAL') return [];
  return [{ target: link.kind, id: link.targetId, path: `${path}.targetId` }];
}

export function sectionReferences(sections: readonly PageSection[]): Reference[] {
  return sections.flatMap((section, i): Reference[] => {
    const at = `sections.${i}`;
    const list = (target: Target, ids: readonly string[], field: string) =>
      ids.map((id, n) => ({ target, id, path: `${at}.${field}.${n}` }));
    switch (section.type) {
      case 'HERO':
        return [
          { target: 'MEDIA', id: section.mediaId, path: `${at}.mediaId` },
          ...linkReferences(section.link, `${at}.link`),
        ];
      case 'BANNER_ROW':
        return list('BANNER', section.bannerIds, 'bannerIds');
      case 'CATEGORY_TILES':
        return list('CATEGORY', section.categoryIds, 'categoryIds');
      case 'PRODUCT_RAIL': {
        const source = section.source;
        if (source.kind === 'PRODUCTS') {
          return list('PRODUCT', source.productIds, 'source.productIds');
        }
        return source.kind === 'COLLECTION'
          ? [{ target: 'COLLECTION', id: source.collectionId, path: `${at}.source.collectionId` }]
          : [{ target: 'CATEGORY', id: source.categoryId, path: `${at}.source.categoryId` }];
      }
      default:
        return [];
    }
  });
}

export function menuReferences(items: readonly MenuItem[]): Reference[] {
  type Entry = { link?: ContentLink; children?: Entry[] };
  const walk = (entries: readonly Entry[], path: string): Reference[] =>
    entries.flatMap((entry, i) => [
      ...linkReferences(entry.link, `${path}.${i}.link`),
      ...walk(entry.children ?? [], `${path}.${i}.children`),
    ]);
  return walk(items, 'items');
}

/**
 * Every reference must point at something of the same brand; row-level security already hides
 * other brands, so a foreign id simply does not exist. `marketId` limits which banners fit.
 */
export async function referenceErrors(
  tx: Tx,
  brandId: string,
  references: readonly Reference[],
  marketId: string | null,
): Promise<ApiFieldError[]> {
  const ids = (target: Target) => [
    ...new Set(references.filter((r) => r.target === target).map((r) => r.id)),
  ];
  const where = (target: Target) => ({ brandId, id: { in: ids(target) } });
  const select = { id: true } as const;
  const find: Record<Target, () => Promise<{ id: string }[]>> = {
    MEDIA: () => tx.mediaAsset.findMany({ where: where('MEDIA'), select }),
    BANNER: () =>
      tx.banner.findMany({
        where: {
          ...where('BANNER'),
          status: { not: 'ARCHIVED' },
          OR: [{ marketId: null }, ...(marketId ? [{ marketId }] : [])],
        },
        select,
      }),
    PRODUCT: () => tx.product.findMany({ where: where('PRODUCT'), select }),
    CATEGORY: () => tx.category.findMany({ where: where('CATEGORY'), select }),
    COLLECTION: () => tx.collection.findMany({ where: where('COLLECTION'), select }),
    PAGE: () =>
      tx.contentPage.findMany({
        where: { ...where('PAGE'), status: { not: 'ARCHIVED' }, kind: { not: 'HOMEPAGE' } },
        select,
      }),
  };
  const known = new Map<Target, Set<string>>();
  for (const target of Object.keys(find) as Target[]) {
    if (ids(target).length > 0) {
      known.set(target, new Set((await find[target]()).map((r) => r.id)));
    }
  }
  return references
    .filter((r) => !known.get(r.target)?.has(r.id))
    .map((r) => ({ path: r.path, message: MISSING[r.target] }));
}

/** Rich text and references of a page's sections together. */
export async function sectionErrors(
  tx: Tx,
  brandId: string,
  sections: readonly PageSection[],
  marketId: string | null,
): Promise<ApiFieldError[]> {
  const text = sections.flatMap((section, i) =>
    section.type === 'TEXT'
      ? [
          ...richTextErrors(section.body.en, `sections.${i}.body.en`),
          ...(section.body.ar ? richTextErrors(section.body.ar, `sections.${i}.body.ar`) : []),
        ]
      : [],
  );
  const refs = await referenceErrors(tx, brandId, sectionReferences(sections), marketId);
  return [...text, ...refs].slice(0, 20);
}
