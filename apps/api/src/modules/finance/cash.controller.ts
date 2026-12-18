import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type BranchFinanceSettingInput,
  type CashHandoverCreate,
  type CashHandoverDecision,
  type CashHandoverQuery,
  branchFinanceSettingSchema,
  cashHandoverCreateSchema,
  cashHandoverDecisionSchema,
  cashHandoverQuerySchema,
  z,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { AuthenticatedStaff, RequirePermission } from '../iam/authorization/decorators';
import { CashService } from './cash.service';

const withRidersQuery = z.object({ branchId: z.uuid().optional() }).strict();
type WithRidersQuery = z.infer<typeof withRidersQuery>;

/** Cash on delivery from rider to branch (Phase 9 step 9.4, D9-05, D9-12). */
@ApiTags('admin-finance')
@Controller({ path: 'admin/brands/:brandId/finance', version: '1' })
export class CashController {
  constructor(private readonly cash: CashService) {}

  // Reading needs finance.cash or finance.view; the service checks which branches it reaches.
  @Get('cash/with-riders')
  @AuthenticatedStaff()
  @ApiOperation({ summary: 'Cash still with riders, per branch and rider, with the limit warning' })
  withRiders(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(withRidersQuery)) query: WithRidersQuery,
  ) {
    return this.cash.withRiders(actor, brandId, query);
  }

  @Get('cash/handovers')
  @AuthenticatedStaff()
  @ApiOperation({ summary: 'Cash handovers, newest first' })
  handovers(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(cashHandoverQuerySchema)) query: CashHandoverQuery,
  ) {
    return this.cash.listHandovers(actor, brandId, query);
  }

  @Get('cash/handovers/:handoverId')
  @AuthenticatedStaff()
  @ApiOperation({ summary: 'One handover with its deliveries' })
  handover(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('handoverId', uuidPipe) handoverId: string,
  ) {
    return this.cash.getHandover(actor, brandId, handoverId);
  }

  @Post('cash/handovers')
  @HttpCode(200)
  @RequirePermission('finance.cash')
  @ApiOperation({ summary: "Count a rider's cash; a matching count records the payments" })
  count(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(cashHandoverCreateSchema)) body: CashHandoverCreate,
  ) {
    return this.cash.count(actor, brandId, body);
  }

  @Post('cash/handovers/:handoverId/decision')
  @HttpCode(200)
  @RequirePermission('finance.reconcile')
  @ApiOperation({ summary: 'Approve a counted difference or cancel the count for a recount' })
  decide(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('handoverId', uuidPipe) handoverId: string,
    @Body(new ZodValidationPipe(cashHandoverDecisionSchema)) body: CashHandoverDecision,
  ) {
    return this.cash.decide(actor, brandId, handoverId, body);
  }

  @Get('branches/:branchId/settings')
  @AuthenticatedStaff()
  @ApiOperation({ summary: "A branch's rider cash limit" })
  setting(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('branchId', uuidPipe) branchId: string,
  ) {
    return this.cash.getSetting(actor, brandId, branchId);
  }

  @Put('branches/:branchId/settings')
  @RequirePermission('finance.reconcile')
  @ApiOperation({ summary: "Set or clear a branch's rider cash limit" })
  saveSetting(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('branchId', uuidPipe) branchId: string,
    @Body(new ZodValidationPipe(branchFinanceSettingSchema)) body: BranchFinanceSettingInput,
  ) {
    return this.cash.saveSetting(actor, brandId, branchId, body);
  }
}
