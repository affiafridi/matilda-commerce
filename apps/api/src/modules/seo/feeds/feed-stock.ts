import { availableQuantity } from '@matilda/validation';
import type { Tx } from '../../admin/brand-access';
import type { StorefrontCtx as Ctx } from '../../catalog/public/public-catalog.service';

/** What one unit of a sellable item takes from a branch. A bundle takes several. */
export interface Need {
  productId: string;
  variationId: string | null;
  quantity: number;
  madeToOrder: boolean;
}

/**
 * Whether some branch of the market could supply an item now, by the same stock rules as checkout.
 * Delivery zones, dates and slots depend on the customer and are not part of a feed.
 */
export async function marketStock(tx: Tx, ctx: Ctx, productIds: string[]) {
  const branches = await tx.branch.findMany({
    where: { status: 'ACTIVE', markets: { some: { marketId: ctx.marketId, status: 'ACTIVE' } } },
    select: { id: true },
  });
  const allowed = await tx.productBranch.findMany({ where: { productId: { in: productIds } } });
  const stock = await tx.stockLevel.findMany({
    where: {
      brandId: ctx.brandId,
      branchId: { in: branches.map((b) => b.id) },
      productId: { in: productIds },
    },
  });
  const setting = await tx.inventorySetting.findFirst({ where: { brandId: ctx.brandId } });
  const backorderDefault = setting?.defaultOutOfStock === 'ALLOW_BACKORDER';
  const supplies = (branchId: string, n: Need) => {
    const limits = allowed.filter((a) => a.productId === n.productId);
    if (limits.length && !limits.some((a) => a.branchId === branchId)) return false;
    if (n.madeToOrder) return true;
    const row = stock.find(
      (s) =>
        s.branchId === branchId && s.productId === n.productId && s.variationId === n.variationId,
    );
    if (!row) return false;
    const backorder =
      row.outOfStock === 'ALLOW_BACKORDER' || (row.outOfStock === null && backorderDefault);
    return backorder || availableQuantity(row.onHand, row.reserved) >= n.quantity;
  };
  return (needs: readonly Need[]) => branches.some((b) => needs.every((n) => supplies(b.id, n)));
}
