import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable } from '@nestjs/common';
import { REPORTS, type ReportKey } from '@matilda/validation';
import { Prisma } from '../../generated/prisma/client';
import type { AdminActor } from '../admin/admin-common';
import { withScope } from '../../database/scope';
import { BrandScopedAccess, type Tx } from '../admin/brand-access';

/**
 * Where a report may look: the brand, the market and branch the person filtered on, and the parts
 * of the brand their grants reach (null when a grant covers the whole brand). A filter outside
 * their reach simply finds nothing; it never widens what they see.
 */
export interface ReportScope {
  brandId: string;
  parts: { marketId: string | null; branchId: string | null }[] | null;
  marketId?: string;
  branchId?: string;
}

/**
 * How a report is being run. A screen shows the first rows of each list and must answer quickly;
 * an export file lists every row and may take longer. Set only by server code, never by a request.
 */
interface ReportRun {
  listLimit: number;
  timeoutMs: number;
}
const reportRun = new AsyncLocalStorage<ReportRun>();

/** Table aliases the scope condition may be written for (fixed strings, never user input). */
export type ScopeAlias = 'o' | 'e' | 'd' | 'h' | 'c' | 's' | 'ds';

/**
 * Entry point of every report: money reports need `finance.view`, operations and sales reports
 * `reports.view` (docs/PHASE-9-PLAN.md section 6). A grant limited to a market or a branch sees only
 * that part of the brand, like the order list (D6-03). The admin hiding a link is never the control.
 */
@Injectable()
export class ReportsAccess extends BrandScopedAccess {
  /** The permission a report needs, checked over the brand. */
  requireReport(actor: AdminActor, brandId: string, report: ReportKey): void {
    this.require(actor, brandId, REPORTS[report]);
  }

  /** Runs a report in a brand-scoped transaction with the person's reach worked out. */
  open<T>(
    actor: AdminActor,
    brandId: string,
    report: ReportKey,
    filter: { marketId?: string; branchId?: string },
    fn: (tx: Tx, scope: ReportScope) => Promise<T>,
  ): Promise<T> {
    return this.openWith(actor, brandId, REPORTS[report], filter, fn);
  }

  /** Like `open`, for reads that are not a listed report (the ledger and order list exports). */
  openWith<T>(
    actor: AdminActor,
    brandId: string,
    permission: string,
    filter: { marketId?: string; branchId?: string },
    fn: (tx: Tx, scope: ReportScope) => Promise<T>,
  ): Promise<T> {
    const run = reportRun.getStore();
    if (!run) {
      return this.runReaching(actor, brandId, [permission], (tx) =>
        fn(tx, this.scopeFor(actor, brandId, permission, filter)),
      );
    }
    this.assertReaches(actor, brandId, [permission]);
    return withScope(
      this.prisma.client,
      { brandIds: [brandId] },
      (tx) => fn(tx, this.scopeFor(actor, brandId, permission, filter)),
      { timeout: run.timeoutMs },
    );
  }

  /** Runs `fn` (reports for a file) with every row listed and a longer time limit. */
  static forFile<T>(run: ReportRun, fn: () => Promise<T>): Promise<T> {
    return reportRun.run(run, fn);
  }

  /** Rows a report lists: `screen` on a screen, every row (up to the file limit) in a file. */
  listLimit(screen: number): number {
    return reportRun.getStore()?.listLimit ?? screen;
  }

  /** The person's reach for `permission` in the brand, narrowed by the filter. */
  scopeFor(
    actor: AdminActor,
    brandId: string,
    permission: string,
    filter: { marketId?: string; branchId?: string },
  ): ReportScope {
    return {
      brandId,
      parts: this.parts(actor, brandId, permission),
      marketId: filter.marketId,
      branchId: filter.branchId,
    };
  }

  /**
   * SQL condition keeping rows of `alias` inside the scope. The table must have `brand_id` and
   * `branch_id`; with `hasMarket` false (cash handovers) a market is matched through the branches
   * serving it. A row without a branch is seen only by grants not limited to a branch.
   */
  where(scope: ReportScope, alias: ScopeAlias, hasMarket = true): Prisma.Sql {
    const a = Prisma.raw(alias);
    const market = (id: string) =>
      hasMarket
        ? Prisma.sql`${a}.market_id = ${id}::uuid`
        : Prisma.sql`${a}.branch_id IN (SELECT bm.branch_id FROM branch_market bm WHERE bm.market_id = ${id}::uuid)`;
    const branch = (id: string) => Prisma.sql`${a}.branch_id = ${id}::uuid`;
    const conditions = [Prisma.sql`${a}.brand_id = ${scope.brandId}::uuid`];
    if (scope.marketId) conditions.push(market(scope.marketId));
    if (scope.branchId) conditions.push(branch(scope.branchId));
    if (scope.parts) {
      const parts = scope.parts.map(
        (p) =>
          Prisma.sql`(${Prisma.join(
            [
              ...(p.marketId ? [market(p.marketId)] : []),
              ...(p.branchId ? [branch(p.branchId)] : []),
            ],
            ' AND ',
          )})`,
      );
      conditions.push(
        parts.length > 0 ? Prisma.sql`(${Prisma.join(parts, ' OR ')})` : Prisma.sql`FALSE`,
      );
    }
    return Prisma.join(conditions, ' AND ');
  }

  private parts(actor: AdminActor, brandId: string, permission: string): ReportScope['parts'] {
    const reaching = actor.grants.filter(
      (g) =>
        g.permissions.has(permission) && (g.scope.brandId == null || g.scope.brandId === brandId),
    );
    if (reaching.some((g) => g.scope.marketId == null && g.scope.branchId == null)) return null;
    return reaching.map((g) => ({
      marketId: g.scope.marketId ?? null,
      branchId: g.scope.branchId ?? null,
    }));
  }
}
