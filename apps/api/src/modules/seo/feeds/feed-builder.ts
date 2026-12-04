import { Injectable } from '@nestjs/common';
import { formatMinorUnits, storefrontPath } from '@matilda/validation';
import type { Tx } from '../../admin/brand-access';
import {
  PublicCatalogService,
  type StorefrontCtx as Ctx,
} from '../../catalog/public/public-catalog.service';
import type { MarketPlace } from '../seo-places';
import { type Need, marketStock } from './feed-stock';
import { type FeedItem, type FeedProblem, checkFeedItem } from './google-feed';

export interface SkippedItem {
  productId: string;
  variationId: string | null;
  name: string;
  missing: FeedProblem[];
}

export interface FeedPlace {
  market: MarketPlace;
  origin: string;
  brandName: string;
}

interface Price {
  amount: number;
  regular: number;
  onSale: boolean;
}

const BATCH = 200;

const plain = (text: string | null | undefined) =>
  text
    ?.replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || null;

/**
 * The items of one feed: every live product of the market, variations one by one. An item without
 * everything Google requires is left out and reported, never filled with made up values.
 */
@Injectable()
export class FeedBuilder {
  constructor(private readonly catalog: PublicCatalogService) {}

  async build(tx: Tx, ctx: Ctx, place: FeedPlace, includeOutOfStock: boolean) {
    const items: FeedItem[] = [];
    const skipped: SkippedItem[] = [];
    let after: string | null = null;
    for (;;) {
      const products: Awaited<ReturnType<FeedBuilder['batch']>> = await this.batch(tx, ctx, after);
      if (products.length === 0) break;
      after = products.at(-1)!.id;
      await this.add(tx, ctx, place, products, (candidate) => {
        const { name, variationId, productId, price, needs, inStock, ...fields } = candidate;
        const available = inStock(needs);
        if (!available && !includeOutOfStock) return;
        const money = (minor: number) => `${formatMinorUnits(minor, ctx.digits)} ${ctx.currency}`;
        const checked = checkFeedItem({
          ...fields,
          id: variationId ?? productId,
          groupId: variationId ? productId : null,
          inStock: available,
          price: price ? money(price.regular) : null,
          salePrice: price?.onSale ? money(price.amount) : null,
        });
        if ('item' in checked) items.push(checked.item);
        else skipped.push({ productId, variationId, name, missing: checked.missing });
      });
    }
    return { items, skipped };
  }

  private batch(tx: Tx, ctx: Ctx, after: string | null) {
    return tx.product.findMany({
      where: this.catalog.liveWhere(ctx, after ? [{ id: { gt: after } }] : []),
      orderBy: { id: 'asc' },
      take: BATCH,
      include: { translations: true },
    });
  }

  /** Offers every sellable item of these products. */
  private async add(
    tx: Tx,
    ctx: Ctx,
    place: FeedPlace,
    products: Awaited<ReturnType<FeedBuilder['batch']>>,
    offer: (candidate: {
      productId: string;
      variationId: string | null;
      name: string;
      title: string | null;
      description: string | null;
      link: string | null;
      imageLink: string | null;
      additionalImages: string[];
      brand: string;
      price: Price | null;
      needs: Need[];
      inStock: (needs: readonly Need[]) => boolean;
    }) => void,
  ): Promise<void> {
    const ids = products.map((p) => p.id);
    const cards = new Map((await this.catalog.cards(tx, ctx, products)).map((c) => [c.id, c]));
    const media = await tx.productMedia.findMany({
      where: { productId: { in: ids } },
      orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
      select: { productId: true, mediaAssetId: true },
    });
    const images = await this.catalog.images(
      tx,
      ctx,
      media.map((m) => m.mediaAssetId),
    );
    const bundled = await tx.bundleItem.findMany({
      where: { bundleProductId: { in: ids } },
      include: { componentProduct: { select: { madeToOrder: true } } },
    });
    const inStock = await marketStock(tx, ctx, [
      ...new Set([...ids, ...bundled.map((b) => b.componentProductId)]),
    ]);
    const absolute = (urls: Record<string, string> | undefined) => {
      const path = urls?.large ?? urls?.medium ?? urls?.thumbnail;
      return path && place.origin ? `${place.origin}${path}` : null;
    };

    for (const p of products) {
      // Without its own translation an item has no title or text in this language.
      const t = p.translations.find((x) => x.language === ctx.language);
      const gallery = media
        .filter((m) => m.productId === p.id)
        .flatMap((m) => absolute(images.get(m.mediaAssetId)?.urls) ?? []);
      const link =
        t && place.origin
          ? `${place.origin}${storefrontPath(place.market.iso2, ctx.language, 'PRODUCT', t.slug)}`
          : null;
      const needs = (variationId: string | null): Need[] =>
        p.type === 'BUNDLE'
          ? bundled
              .filter((b) => b.bundleProductId === p.id)
              .map((b) => ({
                productId: b.componentProductId,
                variationId: b.componentVariationId,
                quantity: b.quantity,
                madeToOrder: b.componentProduct.madeToOrder,
              }))
          : [{ productId: p.id, variationId, quantity: 1, madeToOrder: p.madeToOrder }];
      const one = (
        variationId: string | null,
        suffix: string,
        image: string | null,
        price: Price | null,
      ) => {
        const main = image ?? gallery[0] ?? null;
        offer({
          productId: p.id,
          variationId,
          name: t?.name ?? p.translations[0]?.name ?? '',
          title: t ? [t.name, suffix].filter(Boolean).join(' - ') : null,
          description:
            plain(t?.shortDescription) ?? plain(t?.description) ?? plain(t?.seoDescription),
          link: link && variationId ? `${link}?variation=${variationId}` : link,
          imageLink: main,
          additionalImages: gallery.filter((url) => url !== main),
          brand: place.brandName,
          price,
          needs: needs(variationId),
          inStock,
        });
      };

      if (p.type !== 'VARIABLE') {
        one(null, '', null, cards.get(p.id)?.price ?? null);
        continue;
      }
      const variations = await this.catalog.variations(tx, ctx, p.id);
      // A variable product with nothing priced here is reported once.
      if (variations.length === 0) one(null, '', null, null);
      for (const v of variations) {
        const suffix = v.choices.map((c) => c.valueLabel).join(', ');
        one(v.id, suffix, absolute(v.image?.urls), v.price);
      }
    }
  }
}
