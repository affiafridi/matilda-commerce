import { Injectable } from '@nestjs/common';
import type { SummaryRebuildInput } from '@matilda/validation';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import { type AdminActor, notFound } from '../admin/admin-common';
import { rebuildBrandDays, rebuildRecent } from './daily-summary';
import { ReportsAccess } from './reports-common';

const platform = { brandIds: [], platform: true } as const;
/** Rebuilds may read a year of orders: longer than a screen request may take. */
const REBUILD_TIMEOUT_MS = 120_000;
/** Days the first run of a process goes back, so days missed while nothing ran are built again. */
export const CATCH_UP_DAYS = 35;
/** Overlap between runs, so an order changed while the last run worked is not missed. */
const OVERLAP_MS = 5 * 60_000;

/** Runs the daily sales summary rebuilds (D9-08): the regular job and a rebuild on request. */
@Injectable()
export class DailySummaryService {
  /** When this process last started a regular run; none yet means catch up first. */
  private lastRunAt: Date | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ReportsAccess,
  ) {}

  /**
   * The regular run over every brand: recent days and days with orders changed since the last run.
   * The first run of a process also catches up on the last `CATCH_UP_DAYS` days.
   */
  async runRecent(): Promise<{ rows: number }> {
    const startedAt = new Date();
    const since = this.lastRunAt
      ? new Date(this.lastRunAt.getTime() - OVERLAP_MS)
      : new Date(startedAt.getTime() - 3_600_000);
    const days = this.lastRunAt ? 3 : CATCH_UP_DAYS;
    const rows = await withScope(
      this.prisma.client,
      platform,
      (tx) => rebuildRecent(tx, days, since),
      { timeout: REBUILD_TIMEOUT_MS },
    );
    this.lastRunAt = startedAt;
    return { rows };
  }

  /** Rebuilds a brand's days on request (after the migration, or after fixing old orders). */
  async rebuild(actor: AdminActor, brandId: string, input: SummaryRebuildInput) {
    this.access.require(actor, brandId, 'finance.view');
    return withScope(
      this.prisma.client,
      { brandIds: [brandId] },
      async (tx) => {
        const brand = await tx.brand.findFirst({ where: { id: brandId }, select: { id: true } });
        if (!brand) throw notFound('Brand');
        const rows = await rebuildBrandDays(tx, brandId, input.from, input.to);
        await this.access.record(
          tx,
          actor,
          brandId,
          'reports.summary_rebuild',
          'daily_sales_summary',
          brandId,
          undefined,
          { from: input.from, to: input.to, rows },
        );
        return { from: input.from, to: input.to, rows };
      },
      { timeout: REBUILD_TIMEOUT_MS },
    );
  }
}
