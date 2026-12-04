import type { Prisma } from '../../generated/prisma/client';
import { type AdminActor } from '../admin/admin-common';
import { can } from '../iam/authorization/scope';

const NOTHING: Prisma.CustomerOrderWhereInput = { id: { in: [] } };

/**
 * Data scope of orders (D6-03): an order belongs to its market and, once assigned, its branch. A
 * grant limited to a market or a branch sees only the orders inside it; an order not yet assigned
 * to a branch is visible only to grants that are not limited to a branch.
 */
export function orderVisibility(
  actor: AdminActor,
  brandId: string,
  permission: string,
): Prisma.CustomerOrderWhereInput {
  const reaching = actor.grants.filter(
    (g) =>
      g.permissions.has(permission) && (g.scope.brandId == null || g.scope.brandId === brandId),
  );
  // Nothing granted means nothing visible: an empty OR would match every row, so say it outright.
  if (reaching.length === 0) return NOTHING;
  if (reaching.some((g) => g.scope.marketId == null && g.scope.branchId == null)) return {};
  return {
    OR: reaching.map((g) => ({
      ...(g.scope.marketId ? { marketId: g.scope.marketId } : {}),
      ...(g.scope.branchId ? { branchId: g.scope.branchId } : {}),
    })),
  };
}

export interface OrderScopeFields {
  brandId: string;
  marketId: string;
  branchId: string | null;
}

/** Does the actor hold `permission` over this order's market and branch? */
export function canOnOrder(
  actor: AdminActor,
  permission: string,
  order: OrderScopeFields,
): boolean {
  return can(actor.grants, permission, {
    brandId: order.brandId,
    marketId: order.marketId,
    branchId: order.branchId,
  });
}
