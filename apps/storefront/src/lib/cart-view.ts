import { CARD_ADDON_GROUPS } from './card';
import { api } from './server';
import type { ProductCard, ProductDetail } from './types';

/** The parts of the API's cart that the shop shows. Amounts are the API's, never recomputed. */
export interface ApiCart {
  couponCode: string | null;
  lines: Array<{
    id: string;
    productId: string;
    variationId: string | null;
    quantity: number;
    note: string | null;
    options: unknown[];
    addOns: Array<{ addOnId: string; quantity: number }>;
    bundleChoices: unknown[];
    issues: unknown[];
  }>;
  quote: {
    lines: Array<{
      cartLineId: string | null;
      addonItemId?: string | null;
      quantity: number;
      unitMinor: number;
    }>;
    totals: {
      currency: string;
      subtotalMinor: number;
      discountMinor: number;
      deliveryFeeMinor: number;
      totalMinor: number;
    };
  };
}

export interface CartLine {
  id: string;
  quantity: number;
  /** Empty when the product can no longer be bought. */
  name: string;
  slug: string | null;
  image: string | null;
  variation: Array<{ attribute: string; valueLabel: string }>;
  extras: string[];
  /** The extras with what each costs, for the order summary. */
  extraPrices: Array<{
    label: string;
    group: string;
    image: string | null;
    quantity: number;
    total: number;
  }>;
  /** The bouquet alone, without its extras; null like `total`. */
  ownTotal: number | null;
  note: string | null;
  /** True when a written card is among the extras: checkout then asks what to write on it. */
  card: boolean;
  /** Null when the line cannot be bought now; it is not in the totals. */
  total: number | null;
  unit: number | null;
  /** What to send to put the line back after removing it. */
  again: object;
}

export interface Cart {
  couponCode: string | null;
  count: number;
  lines: CartLine[];
  totals: ApiCart['quote']['totals'];
}

export async function describeCart(cart: ApiCart, language: string, market: string): Promise<Cart> {
  const query = { language, market };
  const ids = [...new Set(cart.lines.map((l) => l.productId))];
  const cards = ids.length
    ? await api<{ items: ProductCard[] }>('/catalog/products', {
        ...query,
        ids: ids.join(','),
        limit: '48',
      })
    : null;
  const products = new Map<string, ProductDetail>();
  await Promise.all(
    (cards?.items ?? []).map(async (card) => {
      const found = await api<ProductDetail>(
        `/catalog/products/${encodeURIComponent(card.slug)}`,
        query,
      );
      if (found) products.set(found.id, found);
    }),
  );
  return {
    couponCode: cart.couponCode,
    count: cart.lines.reduce((sum, l) => sum + l.quantity, 0),
    totals: cart.quote.totals,
    lines: cart.lines.map((line) => {
      const product = products.get(line.productId);
      const priced = cart.quote.lines.filter((q) => q.cartLineId === line.id);
      const total =
        line.issues.length || !priced.length
          ? null
          : priced.reduce((sum, q) => sum + q.unitMinor * q.quantity, 0);
      const addons = product?.addons.flatMap((g) => g.items) ?? [];
      const extraPrices = priced.flatMap((q) => {
        const group = q.addonItemId
          ? product?.addons.find((g) => g.items.some((i) => i.id === q.addonItemId))
          : undefined;
        const item = q.addonItemId ? addons.find((i) => i.id === q.addonItemId) : undefined;
        return item
          ? [
              {
                label: item.label,
                group: group?.key ?? '',
                image: item.image?.urls.thumbnail ?? null,
                quantity: q.quantity,
                total: q.unitMinor * q.quantity,
              },
            ]
          : [];
      });
      const ownTotal =
        total === null ? null : total - extraPrices.reduce((sum, e) => sum + e.total, 0);
      return {
        id: line.id,
        quantity: line.quantity,
        name: product?.name ?? '',
        slug: product?.slug ?? null,
        image: product?.image?.urls.medium ?? null,
        variation:
          product?.variations
            .find((v) => v.id === line.variationId)
            ?.choices.map(({ attribute, valueLabel }) => ({ attribute, valueLabel })) ?? [],
        extras: line.addOns.flatMap((a) => {
          const item = addons.find((i) => i.id === a.addOnId);
          if (!item) return [];
          return a.quantity > 1 ? `${item.label} × ${a.quantity}` : item.label;
        }),
        extraPrices,
        ownTotal,
        note: line.note,
        card: line.addOns.some((a) =>
          product?.addons.some(
            (g) => CARD_ADDON_GROUPS.includes(g.key) && g.items.some((i) => i.id === a.addOnId),
          ),
        ),
        total,
        unit: total === null ? null : Math.round(total / line.quantity),
        again: {
          productId: line.productId,
          variationId: line.variationId ?? undefined,
          quantity: line.quantity,
          note: line.note ?? undefined,
          options: line.options,
          addOns: line.addOns,
          bundleChoices: line.bundleChoices,
        },
      };
    }),
  };
}
