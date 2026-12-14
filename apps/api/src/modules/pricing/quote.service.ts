import { Injectable } from '@nestjs/common';
import type { QuoteLine, QuoteTotals, TranslatedText } from '@matilda/validation';
import { AddonResolver } from '../catalog/addon-resolver';
import { ApiException } from '../../common/errors/api-exception';
import type { AppliedPromotion } from '../promotions/promotion-engine';
import { type CouponState, PromotionEvaluator } from '../promotions/promotion-evaluator.service';
import type { Tx } from '../admin/brand-access';
import { type DeliveryQuote, priceDelivery } from './delivery-fee';
import { computeTax } from './tax';
import {
  type AddonGroupDef,
  baseUnit,
  type BundleItemDef,
  type LineError,
  type OptionGroupDef,
  type PriceDef,
  type PricingInputLine,
  type ProductDef,
  composeTotals,
  priceCart,
} from './pricing-engine';

export interface QuoteContext {
  brandId: string;
  marketId: string;
  /** Must be one of the market's currencies; the cart carries it. */
  currency: string;
  /** The moment prices, sales and publishing windows are judged at. */
  at: Date;
  /** Signed-in customer, for customer-only promotions and per-customer limits. */
  customerId?: string | null;
  /** Coupon code the shopper entered (upper-case). */
  couponCode?: string | null;
  /** Price without promotions (used to validate one line, and to price gifts). */
  skipPromotions?: boolean;
  /** The shopper's delivery choice; without both, no fee is quoted yet. */
  delivery?: { areaId: string | null; methodId: string | null } | null;
  /** Staff overrides, for manual orders only. */
  overrides?: QuoteOverrides;
}

/**
 * Staff overrides of a manual order (D6-03). The caller has already checked the permission and the
 * reason; the engine only applies them, so tax and totals stay consistent. Never set for a shopper.
 */
export interface QuoteOverrides {
  /** Replaces the delivery fee (zero waives it). It does not lift a delivery problem. */
  deliveryFeeMinor?: number;
  /** An extra discount on the goods, shared across the lines in proportion to their amounts. */
  extraDiscountMinor?: number;
}

/** Shares `amount` across `weights` in proportion, in whole minor units that add up exactly. */
export function allocateProportionally(amount: number, weights: readonly number[]): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return weights.map(() => 0);
  const shares = weights.map((w) => Math.floor((amount * w) / total));
  let left = amount - shares.reduce((a, b) => a + b, 0);
  const order = weights
    .map((w, i) => ({ i, remainder: (amount * w) % total }))
    .sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    shares[i] = (shares[i] ?? 0) + 1;
    left -= 1;
  }
  return shares;
}

export interface Quote {
  marketId: string;
  currency: string;
  at: Date;
  lines: QuoteLine[];
  totals: QuoteTotals;
  /** Null until an area and a method are chosen. */
  delivery: DeliveryQuote | null;
  /** The market's tax rule the totals were built with. */
  tax: { rateBps: number; inclusive: boolean };
  promotions: {
    applied: AppliedPromotion[];
    coupon: CouponState | null;
    /** A free-delivery promotion applies (it waives the delivery fee). */
    freeDelivery: boolean;
  };
}

const texts = <T extends { language: string }>(rows: T[], pick: (r: T) => string): TranslatedText =>
  Object.fromEntries(rows.map((r) => [r.language, pick(r)]));

const priceOf = (
  row:
    | {
        regularMinor: number;
        saleMinor: number | null;
        saleStartsAt: Date | null;
        saleEndsAt: Date | null;
      }
    | undefined,
): PriceDef | null =>
  row
    ? {
        regular: row.regularMinor,
        sale: row.saleMinor,
        saleStartsAt: row.saleStartsAt,
        saleEndsAt: row.saleEndsAt,
      }
    : null;

/**
 * Loads the catalog data a cart needs, inside the caller's brand-scoped transaction (row-level
 * security keeps it to one brand), and prices it with the pure engine. The brand and market come
 * from trusted context, never from the request body; every price comes from the database.
 */
@Injectable()
export class QuoteService {
  /** Stateless: decides which extras a product offers. */
  private readonly addons = new AddonResolver();

  constructor(private readonly promotions: PromotionEvaluator) {}

  /** Prices cart lines, or throws 422 `CART_INVALID` listing each problem by line. */
  async price(tx: Tx, ctx: QuoteContext, lines: readonly PricingInputLine[]): Promise<Quote> {
    const { quote, errors } = await this.quote(tx, ctx, lines);
    if (errors.length > 0) {
      throw new ApiException(
        422,
        'CART_INVALID',
        'Some items in the cart cannot be bought as chosen',
        errors.map((e) => ({ path: `lines.${e.index}.${e.field}`, message: e.message })),
      );
    }
    return quote;
  }

  /**
   * Prices what can be priced and reports the rest: a line with any problem is left out of the
   * quote and listed in `errors` by its index. The cart view uses this so a product that was
   * unpublished after it was added shows a notice instead of breaking the whole cart.
   */
  async quote(
    tx: Tx,
    ctx: QuoteContext,
    lines: readonly PricingInputLine[],
  ): Promise<{ quote: Quote; errors: LineError[] }> {
    const definitions = await this.load(tx, ctx, lines);
    const priced = priceCart(definitions, lines, ctx.at);

    let quoteLines: QuoteLine[] = priced.lines;
    let discountMinor = 0;
    let promotions: Quote['promotions'] = { applied: [], coupon: null, freeDelivery: false };
    if (!ctx.skipPromotions) {
      const outcome = await this.promotions.evaluate(
        tx,
        {
          brandId: ctx.brandId,
          marketId: ctx.marketId,
          currency: ctx.currency,
          at: ctx.at,
          customerId: ctx.customerId ?? null,
          couponCode: ctx.couponCode ?? null,
        },
        priced.lines,
        (productId, variationId) => this.priceGift(tx, ctx, productId, variationId),
      );
      quoteLines = [
        ...priced.lines.map((l, i) => {
          const discount = outcome.lineDiscounts[i] ?? 0;
          return { ...l, discountMinor: discount, totalMinor: l.totalMinor - discount };
        }),
        ...outcome.gifts,
      ];
      discountMinor = outcome.lineDiscounts.reduce((a, b) => a + b, 0);
      promotions = {
        applied: outcome.applied,
        coupon: outcome.coupon,
        freeDelivery: outcome.freeDelivery,
      };
    }

    const extra = ctx.overrides?.extraDiscountMinor ?? 0;
    if (extra > 0) {
      const room = quoteLines.reduce((a, l) => a + (l.kind === 'GIFT' ? 0 : l.totalMinor), 0);
      if (extra > room) {
        throw new ApiException(
          422,
          'OVERRIDE_TOO_LARGE',
          'The extra discount is more than the goods cost',
          [{ path: 'overrides.extraDiscountMinor', message: `At most ${room} (minor units)` }],
        );
      }
      const shares = allocateProportionally(
        extra,
        quoteLines.map((l) => (l.kind === 'GIFT' ? 0 : l.totalMinor)),
      );
      quoteLines = quoteLines.map((l, i) => ({
        ...l,
        discountMinor: l.discountMinor + (shares[i] ?? 0),
        totalMinor: l.totalMinor - (shares[i] ?? 0),
      }));
      discountMinor += extra;
    }

    const goodsMinor = priced.subtotalMinor - discountMinor;
    const market = await tx.market.findUnique({
      where: { id: ctx.marketId },
      select: { countryId: true, taxRateBps: true, taxInclusive: true },
    });
    const delivery = market
      ? await this.deliveryFor(tx, ctx, market.countryId, goodsMinor, promotions.freeDelivery)
      : null;
    const feeOverride = ctx.overrides?.deliveryFeeMinor;
    if (delivery && feeOverride !== undefined && !delivery.problem) delivery.feeMinor = feeOverride;
    const feeMinor = delivery?.feeMinor ?? 0;
    // A market the scope cannot see prices nothing anyway, so the fallback is never shown.
    const tax = { rateBps: market?.taxRateBps ?? 0, inclusive: market?.taxInclusive ?? true };
    const breakdown = computeTax(
      tax,
      quoteLines.map((l) => l.totalMinor),
      feeMinor,
    );

    return {
      errors: priced.errors,
      quote: {
        marketId: ctx.marketId,
        currency: ctx.currency,
        at: ctx.at,
        lines: quoteLines.map((l, i) => ({ ...l, taxMinor: breakdown.lineTaxMinor[i] ?? 0 })),
        totals: composeTotals({
          currency: ctx.currency,
          subtotalMinor: priced.subtotalMinor,
          discountMinor,
          deliveryFeeMinor: feeMinor,
          taxMinor: breakdown.taxMinor,
          taxInclusive: tax.inclusive,
        }),
        delivery,
        tax,
        promotions,
      },
    };
  }

  /**
   * The fee for the chosen area and method. The area comes from the shopper but is only ever
   * looked up inside this brand and market: its zone is the active one that contains it, and the
   * fee is that zone's charge for the method in the cart's currency.
   */
  private async deliveryFor(
    tx: Tx,
    ctx: QuoteContext,
    countryId: string,
    goodsMinor: number,
    freeDelivery: boolean,
  ): Promise<DeliveryQuote | null> {
    const areaId = ctx.delivery?.areaId;
    const methodId = ctx.delivery?.methodId;
    if (!areaId || !methodId) return null;
    // The zone that covers the area: the most specific location in its chain of parents wins,
    // exactly as the availability service resolves it.
    const chain: string[] = [];
    for (let id: string | null = areaId; id && chain.length < 4;) {
      const area: { id: string; parentId: string | null } | null = await tx.deliveryArea.findFirst({
        where: { id, countryId, status: 'ACTIVE' },
        select: { id: true, parentId: true },
      });
      if (!area) break;
      chain.push(area.id);
      id = area.parentId;
    }
    const links = chain.length
      ? await tx.deliveryZoneArea.findMany({
          where: { marketId: ctx.marketId, areaId: { in: chain }, zone: { status: 'ACTIVE' } },
          select: { zoneId: true, areaId: true },
        })
      : [];
    const link = chain.map((id) => links.find((l) => l.areaId === id)).find(Boolean) ?? null;
    const charge = link
      ? await tx.zoneCharge.findFirst({
          where: {
            zoneId: link.zoneId,
            methodId,
            currencyCode: ctx.currency,
            method: { status: 'ACTIVE' },
          },
          select: { feeMinor: true, minimumOrderMinor: true, freeOverMinor: true },
        })
      : null;
    return priceDelivery({
      areaId,
      methodId,
      zoneId: link?.zoneId ?? null,
      charge,
      goodsMinor,
      freeDelivery,
    });
  }

  /** A free gift as a zero-price line, or null when the product cannot be sold as it is right now. */
  private async priceGift(
    tx: Tx,
    ctx: QuoteContext,
    productId: string,
    variationId: string | null,
  ): Promise<QuoteLine | null> {
    const { quote, errors } = await this.quote(
      tx,
      { ...ctx, skipPromotions: true, delivery: null },
      [
        {
          productId,
          variationId: variationId ?? undefined,
          quantity: 1,
          options: [],
          addOns: [],
          bundleChoices: [],
        },
      ],
    );
    const line = quote.lines.find((l) => l.kind === 'PRODUCT');
    if (errors.length > 0 || !line) return null;
    return {
      ...line,
      kind: 'GIFT',
      cartLineId: null,
      unitMinor: 0,
      discountMinor: 0,
      taxMinor: 0,
      totalMinor: 0,
    };
  }

  /**
   * Name and unit price of the add-ons that are products (D3-08). As in the shop, one is sold only
   * while its product is live in this market and, for a size, while that size is active.
   */
  private async productAddons(
    tx: Tx,
    ctx: QuoteContext,
    items: ReadonlyArray<{ addonProductId: string | null; addonVariationId: string | null }>,
  ) {
    const productIds = [...new Set(items.flatMap((i) => i.addonProductId ?? []))];
    const variationIds = [...new Set(items.flatMap((i) => i.addonVariationId ?? []))];
    const [live, rows] = productIds.length
      ? await Promise.all([
          tx.product.findMany({
            where: { ...this.liveProducts(ctx), id: { in: productIds } },
            select: {
              id: true,
              translations: { select: { language: true, name: true } },
              variations: { where: { deletedAt: null, active: true }, select: { id: true } },
            },
          }),
          tx.marketPrice.findMany({
            where: {
              brandId: ctx.brandId,
              marketId: ctx.marketId,
              currencyCode: ctx.currency,
              OR: [{ productId: { in: productIds } }, { variationId: { in: variationIds } }],
            },
          }),
        ])
      : [[], []];
    return (item: { addonProductId: string | null; addonVariationId: string | null }) => {
      const product = live.find((p) => p.id === item.addonProductId);
      const size = item.addonVariationId;
      const sold = product && (!size || product.variations.some((v) => v.id === size));
      const price = sold
        ? priceOf(rows.find((r) => (size ? r.variationId === size : r.productId === product.id)))
        : null;
      return {
        label: texts(product?.translations ?? [], (t) => t.name),
        unitMinor: price ? baseUnit(price, ctx.at).amount : null,
      };
    };
  }

  /** Published, inside its schedule, sold in this market, and not deleted. */
  private liveProducts(ctx: QuoteContext) {
    return {
      brandId: ctx.brandId,
      deletedAt: null,
      status: 'PUBLISHED' as const,
      AND: [
        { OR: [{ publishAt: null }, { publishAt: { lte: ctx.at } }] },
        { OR: [{ unpublishAt: null }, { unpublishAt: { gt: ctx.at } }] },
        { ProductMarketProductRel0: { some: { marketId: ctx.marketId } } },
      ],
    };
  }

  private async load(
    tx: Tx,
    ctx: QuoteContext,
    lines: readonly PricingInputLine[],
  ): Promise<Map<string, ProductDef>> {
    const ids = [...new Set(lines.map((l) => l.productId))];
    if (ids.length === 0) return new Map();
    const money = { marketId: ctx.marketId, currencyCode: ctx.currency };

    const products = await tx.product.findMany({
      where: { ...this.liveProducts(ctx), id: { in: ids } },
      select: {
        id: true,
        type: true,
        sku: true,
        minQuantity: true,
        maxQuantity: true,
        translations: { select: { language: true, name: true } },
        variations: {
          where: { deletedAt: null },
          select: { id: true, sku: true, active: true },
        },
        OptionGroupProductRel0: {
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true,
            key: true,
            type: true,
            required: true,
            minSelect: true,
            maxSelect: true,
            maxLength: true,
            translations: { select: { language: true, label: true } },
            rules: {
              select: { dependsOnGroupId: true, operator: true, dependsOnChoiceId: true },
            },
            choices: {
              orderBy: { sortOrder: 'asc' },
              select: {
                id: true,
                key: true,
                translations: { select: { language: true, label: true } },
              },
            },
          },
        },
        BundleItemBundleProductRel0: {
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true,
            componentProductId: true,
            componentVariationId: true,
            quantity: true,
          },
        },
      },
    });

    // The extras each product offers: its own, assigned ones, and browsable ones (the resolver decides).
    const placed = await this.addons.resolve(
      tx,
      ctx.brandId,
      products.map((p) => p.id),
      ctx.at,
    );
    const groupRows = await tx.addonGroup.findMany({
      where: {
        brandId: ctx.brandId,
        id: {
          in: [...new Set([...placed.values()].flatMap((list) => list.map((g) => g.groupId)))],
        },
      },
      select: {
        id: true,
        key: true,
        required: true,
        minSelect: true,
        maxSelect: true,
        items: {
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true,
            key: true,
            kind: true,
            maxQuantity: true,
            addonProductId: true,
            addonVariationId: true,
            translations: { select: { language: true, label: true } },
            prices: { where: money, select: { deltaMinor: true } },
          },
        },
      },
    });

    const simpleOrBundle = products.filter((p) => p.type !== 'VARIABLE').map((p) => p.id);
    const variationIds = products.flatMap((p) => p.variations.map((v) => v.id));
    const groupIds = products.flatMap((p) => p.OptionGroupProductRel0.map((g) => g.id));
    const choiceIds = products.flatMap((p) =>
      p.OptionGroupProductRel0.flatMap((g) => g.choices.map((c) => c.id)),
    );
    const componentIds = [
      ...new Set(
        products.flatMap((p) => p.BundleItemBundleProductRel0.map((b) => b.componentProductId)),
      ),
    ];

    const [prices, optionPrices, components] = await Promise.all([
      tx.marketPrice.findMany({
        where: {
          ...money,
          brandId: ctx.brandId,
          OR: [{ productId: { in: simpleOrBundle } }, { variationId: { in: variationIds } }],
        },
      }),
      tx.optionPrice.findMany({
        where: {
          ...money,
          brandId: ctx.brandId,
          OR: [{ optionGroupId: { in: groupIds } }, { optionChoiceId: { in: choiceIds } }],
        },
        select: { optionGroupId: true, optionChoiceId: true, deltaMinor: true },
      }),
      componentIds.length === 0
        ? Promise.resolve([])
        : tx.product.findMany({
            where: { id: { in: componentIds }, brandId: ctx.brandId, deletedAt: null },
            select: {
              id: true,
              type: true,
              variations: { where: { deletedAt: null, active: true }, select: { id: true } },
            },
          }),
    ]);

    const productPrice = new Map(
      prices.filter((p) => p.productId).map((p) => [p.productId as string, p]),
    );
    const variationPrice = new Map(
      prices.filter((p) => p.variationId).map((p) => [p.variationId as string, p]),
    );
    const groupDelta = new Map(
      optionPrices
        .filter((p) => p.optionGroupId)
        .map((p) => [p.optionGroupId as string, p.deltaMinor]),
    );
    const choiceDelta = new Map(
      optionPrices
        .filter((p) => p.optionChoiceId)
        .map((p) => [p.optionChoiceId as string, p.deltaMinor]),
    );
    const componentById = new Map(components.map((c) => [c.id, c]));
    const productAddon = await this.productAddons(
      tx,
      ctx,
      groupRows.flatMap((g) => g.items),
    );

    const out = new Map<string, ProductDef>();
    for (const p of products) {
      const options: OptionGroupDef[] = p.OptionGroupProductRel0.map((g) => ({
        id: g.id,
        key: g.key,
        type: g.type,
        label: texts(g.translations, (t) => t.label),
        required: g.required,
        minSelect: g.minSelect,
        maxSelect: g.maxSelect,
        maxLength: g.maxLength,
        groupDeltaMinor: groupDelta.get(g.id) ?? 0,
        rules: g.rules,
        choices: g.choices.map((c) => ({
          id: c.id,
          key: c.key,
          label: texts(c.translations, (t) => t.label),
          deltaMinor: choiceDelta.get(c.id) ?? 0,
        })),
      }));
      const addonGroups: AddonGroupDef[] = (placed.get(p.id) ?? [])
        .flatMap((place) => {
          const g = groupRows.find((row) => row.id === place.groupId);
          if (!g) return [];
          // A group offered only for browsing is never required.
          return [
            {
              ...g,
              required: place.matched && g.required,
              minSelect: place.matched ? g.minSelect : 0,
            },
          ];
        })
        .map((g) => ({
          id: g.id,
          key: g.key,
          required: g.required,
          minSelect: g.minSelect,
          maxSelect: g.maxSelect,
          items: g.items.map((i) => ({
            id: i.id,
            key: i.key,
            kind: i.kind,
            maxQuantity: i.maxQuantity,
            // An add-on that is a product is sold under that product's name and price (D3-08).
            ...(i.kind === 'PRODUCT'
              ? productAddon(i)
              : {
                  label: texts(i.translations, (t) => t.label),
                  unitMinor: i.prices[0]?.deltaMinor ?? null,
                }),
            productId: i.addonProductId,
          })),
        }));
      const bundleItems: BundleItemDef[] = p.BundleItemBundleProductRel0.map((b) => {
        const component = componentById.get(b.componentProductId);
        return {
          id: b.id,
          componentProductId: b.componentProductId,
          fixedVariationId: b.componentVariationId,
          choosableVariationIds:
            !b.componentVariationId && component?.type === 'VARIABLE'
              ? component.variations.map((v) => v.id)
              : [],
          quantity: b.quantity,
        };
      });
      out.set(p.id, {
        id: p.id,
        type: p.type,
        name: texts(p.translations, (t) => t.name),
        sku: p.sku,
        minQuantity: p.minQuantity,
        maxQuantity: p.maxQuantity,
        price: p.type === 'VARIABLE' ? null : priceOf(productPrice.get(p.id)),
        variations: p.variations.map((v) => ({
          id: v.id,
          sku: v.sku,
          active: v.active,
          price: priceOf(variationPrice.get(v.id)),
        })),
        options,
        addonGroups,
        bundleItems,
      });
    }
    return out;
  }
}
