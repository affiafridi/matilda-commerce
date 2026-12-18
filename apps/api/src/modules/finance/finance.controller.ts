import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type FinanceCorrection,
  type LedgerQuery,
  financeCorrectionSchema,
  ledgerQuerySchema,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import { LedgerService } from './ledger.service';

/** The money record for finance staff (Phase 9 step 9.3, D9-01). */
@ApiTags('admin-finance')
@Controller({ path: 'admin/brands/:brandId/finance', version: '1' })
export class FinanceController {
  constructor(private readonly ledger: LedgerService) {}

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
}
