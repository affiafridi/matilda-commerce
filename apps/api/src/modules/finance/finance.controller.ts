import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type DayCloseInput,
  type DayCloseListQuery,
  type DayClosePreviewQuery,
  type DayReopenInput,
  type FinanceCorrection,
  type LedgerQuery,
  dayCloseListQuerySchema,
  dayClosePreviewQuerySchema,
  dayCloseSchema,
  dayReopenSchema,
  financeCorrectionSchema,
  ledgerQuerySchema,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { AuthenticatedStaff, RequirePermission } from '../iam/authorization/decorators';
import { DayCloseService } from './day-close.service';
import { LedgerService } from './ledger.service';

/** The money record (Phase 9 step 9.3, D9-01) and branch day close (step 9.5, D9-06). */
@ApiTags('admin-finance')
@Controller({ path: 'admin/brands/:brandId/finance', version: '1' })
export class FinanceController {
  constructor(
    private readonly ledger: LedgerService,
    private readonly days: DayCloseService,
  ) {}

  @Get('ledger')
  @RequirePermission('finance.view')
  @ApiOperation({
    summary: 'Money in and out by business day, newest first, with totals by method',
  })
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(ledgerQuerySchema)) query: LedgerQuery,
  ) {
    return this.ledger.list(actor, brandId, query);
  }

  @Get('ledger/mismatches')
  @RequirePermission('finance.view')
  @ApiOperation({ summary: 'Orders whose money record differs from their payment' })
  mismatches(@Actor() actor: AdminActor, @Param('brandId', uuidPipe) brandId: string) {
    return this.ledger.mismatches(actor, brandId);
  }

  @Post('corrections')
  @HttpCode(200)
  @RequirePermission('finance.reconcile')
  @ApiOperation({
    summary: 'Record a correction with a reason; the same idempotency key records once',
  })
  correct(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(financeCorrectionSchema)) body: FinanceCorrection,
  ) {
    return this.ledger.correct(actor, brandId, body);
  }

  // Reading needs finance.cash, finance.view or finance.reconcile; the service checks the branch.
  @Get('day-close/preview')
  @AuthenticatedStaff()
  @ApiOperation({ summary: 'One branch day before closing: totals, expected cash, blockers' })
  preview(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(dayClosePreviewQuerySchema)) query: DayClosePreviewQuery,
  ) {
    return this.days.preview(actor, brandId, query);
  }

  @Get('day-close')
  @AuthenticatedStaff()
  @ApiOperation({ summary: 'Closed and reopened branch days, newest first' })
  closedDays(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(dayCloseListQuerySchema)) query: DayCloseListQuery,
  ) {
    return this.days.list(actor, brandId, query);
  }

  @Post('day-close')
  @HttpCode(200)
  @RequirePermission('finance.cash')
  @ApiOperation({ summary: 'Close a branch day with the counted cash' })
  closeDay(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(dayCloseSchema)) body: DayCloseInput,
  ) {
    return this.days.close(actor, brandId, body);
  }

  @Post('day-close/:closeId/reopen')
  @HttpCode(200)
  @RequirePermission('finance.reconcile')
  @ApiOperation({ summary: 'Reopen a closed day with a reason' })
  reopenDay(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('closeId', uuidPipe) closeId: string,
    @Body(new ZodValidationPipe(dayReopenSchema)) body: DayReopenInput,
  ) {
    return this.days.reopen(actor, brandId, closeId, body);
  }
}
