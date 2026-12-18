import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type ReportFilter,
  type SummaryRebuildInput,
  reportFilterSchema,
  summaryRebuildSchema,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import { DailySummaryService } from './daily-summary.service';
import { MoneyReportsService } from './money-reports.service';
import { OperationsReportsService } from './operations-reports.service';
import { SalesAnalyticsService } from './sales-analytics.service';

const filterPipe = new ZodValidationPipe(reportFilterSchema);

/**
 * Reports (Phase 9, docs/PHASE-9-PLAN.md section 5), one route per report. The route checks the
 * report's permission is held somewhere; the service limits every figure to the brand, markets and
 * branches the person reaches. Money reports (step 9.6) need `finance.view`; operations reports
 * (step 9.7) and sales analytics (step 9.8) `reports.view`.
 */
@ApiTags('admin-reports')
@Controller({ path: 'admin/brands/:brandId/reports', version: '1' })
export class ReportsController {
  constructor(
    private readonly money: MoneyReportsService,
    private readonly operations: OperationsReportsService,
    private readonly sales: SalesAnalyticsService,
    private readonly summary: DailySummaryService,
  ) {}

  @Get('sales-summary')
  @RequirePermission('finance.view')
  @ApiOperation({ summary: 'Orders, sales, discounts, delivery fees, tax and refunds by period' })
  salesSummary(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(filterPipe) filter: ReportFilter,
  ) {
    return this.money.salesSummary(actor, brandId, filter);
  }

  @Get('money-received')
  @RequirePermission('finance.view')
  @ApiOperation({ summary: 'Money in and out by payment method, branch and period' })
  moneyReceived(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(filterPipe) filter: ReportFilter,
  ) {
    return this.money.moneyReceived(actor, brandId, filter);
  }

  @Get('outstanding')
  @RequirePermission('finance.view')
  @ApiOperation({ summary: 'Orders still owing money and cash held by riders' })
  outstanding(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(filterPipe) filter: ReportFilter,
  ) {
    return this.money.outstanding(actor, brandId, filter);
  }

  @Get('refunds')
  @RequirePermission('finance.view')
  @ApiOperation({ summary: 'Refunds by status, with reasons and who decided them' })
  refunds(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(filterPipe) filter: ReportFilter,
  ) {
    return this.money.refunds(actor, brandId, filter);
  }

  @Get('tax')
  @RequirePermission('finance.view')
  @ApiOperation({ summary: 'Tax on invoices less tax on credit notes, by period' })
  tax(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(filterPipe) filter: ReportFilter,
  ) {
    return this.money.tax(actor, brandId, filter);
  }

  @Get('cash-days')
  @RequirePermission('finance.view')
  @ApiOperation({ summary: 'Branch days: expected against counted cash, open days, differences' })
  cashDays(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(filterPipe) filter: ReportFilter,
  ) {
    return this.money.cashDays(actor, brandId, filter);
  }

  @Get('deliveries')
  @RequirePermission('reports.view')
  @ApiOperation({ summary: 'Trips on time, late and failed, by branch, area and rider' })
  deliveries(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(filterPipe) filter: ReportFilter,
  ) {
    return this.operations.deliveries(actor, brandId, filter);
  }

  @Get('riders')
  @RequirePermission('reports.view')
  @ApiOperation({ summary: 'Trips, failed trips, time out and cash held, per rider' })
  riders(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(filterPipe) filter: ReportFilter,
  ) {
    return this.operations.riders(actor, brandId, filter);
  }

  @Get('orders')
  @RequirePermission('reports.view')
  @ApiOperation({ summary: 'Orders by status and branch, cancellations, busy times, slots used' })
  orders(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(filterPipe) filter: ReportFilter,
  ) {
    return this.operations.orders(actor, brandId, filter);
  }

  @Get('production')
  @RequirePermission('reports.view')
  @ApiOperation({ summary: 'Production waiting and preparation times, late and overdue tasks' })
  production(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(filterPipe) filter: ReportFilter,
  ) {
    return this.operations.production(actor, brandId, filter);
  }

  @Get('products')
  @RequirePermission('reports.view')
  @ApiOperation({ summary: 'Best sellers: products, sizes, extras, categories, collections' })
  products(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(filterPipe) filter: ReportFilter,
  ) {
    return this.sales.products(actor, brandId, filter);
  }

  @Get('customers')
  @RequirePermission('reports.view')
  @ApiOperation({ summary: 'New and returning customers, repeat rate, top customers' })
  customers(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(filterPipe) filter: ReportFilter,
  ) {
    return this.sales.customers(actor, brandId, filter);
  }

  @Get('channels')
  @RequirePermission('reports.view')
  @ApiOperation({ summary: 'Orders by channel, where shoppers came from, promotions used' })
  channels(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(filterPipe) filter: ReportFilter,
  ) {
    return this.sales.channels(actor, brandId, filter);
  }

  @Get('order-value')
  @RequirePermission('reports.view')
  @ApiOperation({ summary: 'Average order value and items per order by channel and branch' })
  orderValue(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(filterPipe) filter: ReportFilter,
  ) {
    return this.sales.orderValue(actor, brandId, filter);
  }

  @Post('summary/rebuild')
  @HttpCode(200)
  @RequirePermission('finance.view')
  @ApiOperation({ summary: 'Rebuild the daily sales summary for these days (whole brand)' })
  rebuildSummary(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(summaryRebuildSchema)) body: SummaryRebuildInput,
  ) {
    return this.summary.rebuild(actor, brandId, body);
  }
}
