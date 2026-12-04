import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type OrderReasonInput,
  type RefundProcessInput,
  type RefundRequestInput,
  orderReasonSchema,
  refundProcessSchema,
  refundRequestSchema,
  refundStatusSchema,
  z,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { AuthenticatedStaff, RequirePermission } from '../iam/authorization/decorators';
import { RefundsService } from './refunds.service';

const listQuery = z.object({
  status: refundStatusSchema.optional(),
  orderId: z.uuid().optional(),
});
type ListQuery = z.infer<typeof listQuery>;

/** Refund requests, approval and processing for staff (Phase 6 step 6.8, D6-08). */
@ApiTags('admin-refunds')
@Controller({ path: 'admin/brands/:brandId', version: '1' })
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  // Reading needs either permission, so the service checks it per order scope.
  @Get('refunds')
  @AuthenticatedStaff()
  @ApiOperation({ summary: 'Refunds within the actor scope, newest first' })
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(listQuery)) query: ListQuery,
  ) {
    return this.refunds.list(actor, brandId, query);
  }

  @Get('refunds/:refundId')
  @AuthenticatedStaff()
  @ApiOperation({ summary: 'One refund with its decisions' })
  get(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('refundId', uuidPipe) refundId: string,
  ) {
    return this.refunds.get(actor, brandId, refundId);
  }

  @Post('orders/:orderId/refunds')
  @HttpCode(200)
  @RequirePermission('refunds.create')
  @ApiOperation({ summary: 'Ask for money back; the same idempotency key asks once' })
  request(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
    @Body(new ZodValidationPipe(refundRequestSchema)) body: RefundRequestInput,
  ) {
    return this.refunds.request(actor, brandId, orderId, body);
  }

  @Post('refunds/:refundId/approve')
  @HttpCode(200)
  @RequirePermission('refunds.approve')
  @ApiOperation({
    summary: 'Approve a refund someone else requested (a second person above the threshold)',
  })
  approve(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('refundId', uuidPipe) refundId: string,
  ) {
    return this.refunds.approve(actor, brandId, refundId);
  }

  @Post('refunds/:refundId/reject')
  @HttpCode(200)
  @RequirePermission('refunds.approve')
  @ApiOperation({ summary: 'Reject a requested refund, with a reason' })
  reject(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('refundId', uuidPipe) refundId: string,
    @Body(new ZodValidationPipe(orderReasonSchema)) body: OrderReasonInput,
  ) {
    return this.refunds.reject(actor, brandId, refundId, body);
  }

  @Post('refunds/:refundId/process')
  @HttpCode(200)
  @RequirePermission('refunds.approve')
  @ApiOperation({ summary: 'Return the money: through the provider, or recorded with a reference' })
  process(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('refundId', uuidPipe) refundId: string,
    @Body(new ZodValidationPipe(refundProcessSchema)) body: RefundProcessInput,
  ) {
    return this.refunds.process(actor, brandId, refundId, body);
  }
}
