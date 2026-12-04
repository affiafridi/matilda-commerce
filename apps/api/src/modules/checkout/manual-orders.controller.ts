import { Body, Controller, Post } from '@nestjs/common';
import { Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type ManualOrderInput,
  type RepriceOrderInput,
  manualOrderSchema,
  repriceOrderSchema,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import { ManualOrdersService } from './manual-orders.service';
import { OrderRepricingService } from './order-repricing.service';

/** Staff-created orders for phone, WhatsApp and walk-in customers (Phase 6 step 6.4). */
@ApiTags('admin-orders')
@Controller({ path: 'admin/brands/:brandId/orders', version: '1' })
export class ManualOrdersController {
  constructor(
    private readonly manual: ManualOrdersService,
    private readonly repricing: OrderRepricingService,
  ) {}

  @Post('manual')
  @RequirePermission('orders.create')
  @ApiOperation({
    summary: 'Create an order for a customer: priced, checked and held like a website order',
  })
  create(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(manualOrderSchema)) body: ManualOrderInput,
  ) {
    return this.manual.create(actor, brandId, body);
  }

  @Post(':orderId/reprice')
  @RequirePermission('orders.edit')
  @ApiOperation({
    summary:
      'Change the lines and optionally the day and slot of an order still waiting for payment',
    description:
      'Prices again, checks the slot, moves the hold and records a revision with its price effect. Orders with a payment, a discount or a price override are refused.',
  })
  reprice(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
    @Body(new ZodValidationPipe(repriceOrderSchema)) body: RepriceOrderInput,
  ) {
    return this.repricing.reprice(actor, brandId, orderId, body);
  }
}
