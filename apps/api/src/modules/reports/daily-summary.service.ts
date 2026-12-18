import { Injectable } from '@nestjs/common';
import type { SummaryRebuildInput } from '@matilda/validation';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import type { AdminActor } from '../admin/admin-common';
import { rebuildBrandDays, rebuildRecent } from './daily-summary';
import { ReportsAccess } from './reports-common';

const platform = { brandIds: [], platform: true } as const;

/** Runs the daily sales summary rebuilds (D9-08): the regular job and a rebuild on request. */
@Injectable()
export class DailySummaryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ReportsAccess,
  ) {}

  /** The regular run over every brand: recent days and days with recently changed orders. */
  async runRecent(): Promise<{ rows: number }> {
    const rows = await withScope(this.prisma.client, platform, (tx) => rebuildRecent(tx));
    return { rows };
  }

  /** Rebuilds a brand's days on request (after the migration, or after fixing old orders). */
  rebuild(actor: AdminActor, brandId: string, input: SummaryRebuildInput) {
    return this.access.run(actor, brandId, 'finance.view', async (tx) => {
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
    });
  }
}
