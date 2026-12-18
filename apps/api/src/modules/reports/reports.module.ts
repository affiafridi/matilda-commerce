import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { IamModule } from '../iam/iam.module';
import { AllBrandsReportsController } from './all-brands.controller';
import { AllBrandsReportsService } from './all-brands.service';
import { DailySummaryJob } from './daily-summary.job';
import { DailySummaryService } from './daily-summary.service';
import { ExportsController } from './exports.controller';
import { ExportsJob } from './exports.job';
import { ExportsService } from './exports.service';
import { MoneyReportsService } from './money-reports.service';
import { OperationsReportsService } from './operations-reports.service';
import { ReportRunner } from './report-runner';
import { ReportsAccess } from './reports-common';
import { ReportsController } from './reports.controller';
import { SalesAnalyticsService } from './sales-analytics.service';

/**
 * Reports and exports (Phase 9, docs/PHASE-9-PLAN.md): money, operations and sales reports read
 * from the money record, the frozen order totals and a daily summary (D9-03, D9-08), and CSV
 * exports built in the background (D9-07). Money reports are step 9.6, operations reports 9.7,
 * sales analytics and the daily summary job 9.8, exports 9.9 (files kept with the media storage), and the all-brands view of each report (D9-04).
 */
@Module({
  imports: [IamModule, CatalogModule],
  controllers: [ReportsController, AllBrandsReportsController, ExportsController],
  providers: [
    ReportsAccess,
    MoneyReportsService,
    OperationsReportsService,
    SalesAnalyticsService,
    ReportRunner,
    AllBrandsReportsService,
    DailySummaryService,
    DailySummaryJob,
    ExportsService,
    ExportsJob,
  ],
  exports: [ReportsAccess],
})
export class ReportsModule {}
