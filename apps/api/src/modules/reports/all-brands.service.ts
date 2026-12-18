import { Injectable } from '@nestjs/common';
import { REPORTS, type ReportFilter, type ReportKey } from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import type { AdminActor } from '../admin/admin-common';
import { can } from '../iam/authorization/scope';
import { HEADLINE, combineRows, headlineRows } from './all-brands';
import { ReportRunner } from './report-runner';

const platform = { brandIds: [], platform: true } as const;

/**
 * One report over every brand (docs/PHASE-9-PLAN.md section 7, D9-04). Only for people whose grants
 * give the report's permission over the whole of every brand; anyone limited to some brands,
 * markets or branches uses the report of each brand. Each brand's report runs on its own, with its
 * own row-level security, exactly as when opened for that brand; nothing is converted between
 * currencies.
 */
@Injectable()
export class AllBrandsReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reports: ReportRunner,
  ) {}

  async report(actor: AdminActor, report: ReportKey, filter: ReportFilter) {
    const permission = REPORTS[report];
    const brands = await withScope(this.prisma.client, platform, (tx) =>
      tx.brand.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    );
    if (
      brands.length === 0 ||
      !brands.every((b) => can(actor.grants, permission, { brandId: b.id }))
    ) {
      throw new ApiException(
        403,
        'FORBIDDEN',
        'The all-brands view needs access to the whole of every brand. Open the report of one brand.',
      );
    }
    // Markets and branches belong to one brand, so the all-brands view covers each brand whole.
    const wholeBrand: ReportFilter = { ...filter, marketId: undefined, branchId: undefined };
    const byBrand: Record<string, unknown>[] = [];
    const all: Record<string, unknown>[] = [];
    for (const brand of brands) {
      const result = await this.reports.run(report, actor, brand.id, wholeBrand);
      for (const row of headlineRows(report, result)) {
        byBrand.push({ brand: brand.name, ...row });
        all.push(row);
      }
    }
    return {
      report,
      period: { from: filter.from, to: filter.to },
      brands: brands.map((b) => ({ id: b.id, name: b.name })),
      combined: HEADLINE[report] ? combineRows(all) : null,
      byBrand: HEADLINE[report] ? byBrand : null,
    };
  }
}
