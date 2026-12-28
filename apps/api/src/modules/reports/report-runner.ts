import { Injectable } from '@nestjs/common';
import type { ReportFilter, ReportKey } from '@matilda/validation';
import type { AdminActor } from '../admin/admin-common';
import { MoneyReportsService } from './money-reports.service';
import { OperationsReportsService } from './operations-reports.service';
import { SalesAnalyticsService } from './sales-analytics.service';

/** Runs any listed report by its key, for exports and the all-brands view. */
@Injectable()
export class ReportRunner {
  constructor(
    private readonly money: MoneyReportsService,
    private readonly operations: OperationsReportsService,
    private readonly sales: SalesAnalyticsService,
  ) {}

  run(
    kind: ReportKey,
    actor: AdminActor,
    brandId: string,
    filter: ReportFilter,
  ): Promise<Record<string, unknown>> {
    switch (kind) {
      case 'sales-summary':
        return this.money.salesSummary(actor, brandId, filter);
      case 'money-received':
        return this.money.moneyReceived(actor, brandId, filter);
      case 'outstanding':
        return this.money.outstanding(actor, brandId, filter);
      case 'refunds':
        return this.money.refunds(actor, brandId, filter);
      case 'tax':
        return this.money.tax(actor, brandId, filter);
      case 'cash-days':
        return this.money.cashDays(actor, brandId, filter);
      case 'deliveries':
        return this.operations.deliveries(actor, brandId, filter);
      case 'riders':
        return this.operations.riders(actor, brandId, filter);
      case 'orders':
        return this.operations.orders(actor, brandId, filter);
      case 'production':
        return this.operations.production(actor, brandId, filter);
      case 'products':
        return this.sales.products(actor, brandId, filter);
      case 'customers':
        return this.sales.customers(actor, brandId, filter);
      case 'channels':
        return this.sales.channels(actor, brandId, filter);
      case 'order-value':
        return this.sales.orderValue(actor, brandId, filter);
    }
  }
}
