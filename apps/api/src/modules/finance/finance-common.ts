import { Injectable } from '@nestjs/common';
import { ApiException } from '../../common/errors/api-exception';
import { type AdminActor, notFound } from '../admin/admin-common';
import { BrandScopedAccess, type Tx } from '../admin/brand-access';
import { can } from '../iam/authorization/scope';

const forbidden = () =>
  new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');

/**
 * Entry point of every finance call: the money record (ledger), cash on delivery handovers and
 * branch day closes. Permission and brand scope are checked here; branch scope inside each call.
 */
@Injectable()
export class FinanceAccess extends BrandScopedAccess {
  /**
   * Branches of the brand the actor reaches with one of `permissions`: null means every branch
   * (a grant not limited to a market or branch); a market grant reaches the branches serving it.
   */
  async visibleBranches(
    tx: Tx,
    actor: AdminActor,
    brandId: string,
    permissions: readonly string[],
  ): Promise<string[] | null> {
    const reaching = actor.grants.filter(
      (g) =>
        permissions.some((p) => g.permissions.has(p)) &&
        (g.scope.brandId == null || g.scope.brandId === brandId),
    );
    if (reaching.some((g) => g.scope.marketId == null && g.scope.branchId == null)) return null;
    const branches = new Set(reaching.flatMap((g) => (g.scope.branchId ? [g.scope.branchId] : [])));
    const markets = reaching.flatMap((g) =>
      g.scope.marketId && !g.scope.branchId ? [g.scope.marketId] : [],
    );
    if (markets.length > 0) {
      const served = await tx.branchMarket.findMany({
        where: { marketId: { in: markets }, market: { brandId } },
        select: { branchId: true },
      });
      for (const s of served) branches.add(s.branchId);
    }
    return [...branches];
  }

  /**
   * The market of a branch for this brand, after checking the actor holds `permission` there. A
   * branch serving several markets of the brand is allowed through any market the actor reaches.
   */
  async assertBranch(
    tx: Tx,
    actor: AdminActor,
    brandId: string,
    branchId: string,
    permission: string,
  ): Promise<{ marketId: string; currencyCode: string }> {
    const served = await tx.branchMarket.findMany({
      where: { branchId, market: { brandId } },
      select: {
        market: {
          select: {
            id: true,
            currencies: { where: { isDefault: true }, select: { currencyCode: true } },
          },
        },
      },
    });
    if (served.length === 0) throw notFound('Branch');
    const allowed = served.find((s) =>
      can(actor.grants, permission, { brandId, marketId: s.market.id, branchId }),
    );
    if (!allowed) throw forbidden();
    const currencyCode = allowed.market.currencies[0]?.currencyCode;
    if (!currencyCode) throw notFound('Market currency');
    return { marketId: allowed.market.id, currencyCode };
  }
}

/**
 * The branch filter of a list: every branch, or only those the actor reaches. A branch asked for
 * only narrows it: one outside the actor's branches gives an empty list, never that branch's rows.
 */
export const inBranches = (branches: string[] | null, wanted?: string) => {
  if (!wanted) return branches === null ? {} : { branchId: { in: branches } };
  return branches === null || branches.includes(wanted)
    ? { branchId: wanted }
    : { branchId: { in: [] as string[] } };
};
