import { Injectable } from '@nestjs/common';
import { REPORTS, type ReportKey } from '@matilda/validation';
import type { AdminActor } from '../admin/admin-common';
import { BrandScopedAccess } from '../admin/brand-access';

/**
 * Entry point of every report: money reports need `finance.view`, operations and sales reports
 * `reports.view` (docs/PHASE-9-PLAN.md section 6). The admin hiding a link is never the control.
 */
@Injectable()
export class ReportsAccess extends BrandScopedAccess {
  /** The permission a report needs, checked over the brand. */
  requireReport(actor: AdminActor, brandId: string, report: ReportKey): void {
    this.require(actor, brandId, REPORTS[report]);
  }
}
