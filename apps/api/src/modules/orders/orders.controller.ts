import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import {
  type AmendOrderInput,
  type AssignBranchInput,
  type CancelOrderInput,
  type AssignRiderInput,
  type DeliveryUpdateInput,
  type OrderNoteInput,
  type OrderReasonInput,
  type PickupUpdateInput,
  amendOrderSchema,
  assignBranchSchema,
  cancelOrderSchema,
  assignRiderSchema,
  deliveryUpdateSchema,
  orderNoteSchema,
  orderReasonSchema,
  pickupUpdateSchema,
} from '@matilda/validation';
import { OrderManagementService } from './order-management.service';
import { type OrderListQuery, OrdersService, orderListQuery } from './orders.service';

/** Orders for staff: read views (Phase 5 step 5.12) and order management (Phase 6 step 6.3). */
@ApiTags('admin-orders')
@Controller({ path: 'admin/brands/:brandId/orders', version: '1' })
export class AdminOrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly management: OrderManagementService,
  ) {}

  @Get()
  @RequirePermission('orders.view')
  @ApiOperation({ summary: 'Orders of the brand, newest first, with filters and paging' })
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(orderListQuery)) query: OrderListQuery,
  ) {
    return this.orders.list(actor, brandId, query);
  }

  @Get(':orderId')
  @RequirePermission('orders.view')
  @ApiOperation({ summary: 'One order: snapshot, lines, payment and status history' })
  get(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
  ) {
    return this.orders.get(actor, brandId, orderId);
  }

  @Get(':orderId/timeline')
  @RequirePermission('orders.view')
  @ApiOperation({ summary: 'Status changes and staff actions of one order, oldest first' })
  timeline(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
  ) {
    return this.management.timeline(actor, brandId, orderId);
  }

  @Post(':orderId/notes')
  @RequirePermission('orders.edit')
  @ApiOperation({ summary: 'Add an internal note to the order' })
  addNote(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
    @Body(new ZodValidationPipe(orderNoteSchema)) body: OrderNoteInput,
  ) {
    return this.management.addNote(actor, brandId, orderId, body);
  }

  @Post(':orderId/hold')
  @HttpCode(200)
  @RequirePermission('orders.edit')
  @ApiOperation({ summary: 'Put the order on hold, with a reason' })
  hold(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
    @Body(new ZodValidationPipe(orderReasonSchema)) body: OrderReasonInput,
  ) {
    return this.management.hold(actor, brandId, orderId, body);
  }

  @Post(':orderId/resume')
  @HttpCode(200)
  @RequirePermission('orders.edit')
  @ApiOperation({ summary: 'Take the order off hold, with a reason' })
  resume(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
    @Body(new ZodValidationPipe(orderReasonSchema)) body: OrderReasonInput,
  ) {
    return this.management.resume(actor, brandId, orderId, body);
  }

  @Post(':orderId/branch')
  @HttpCode(200)
  @RequirePermission('orders.assign')
  @ApiOperation({ summary: 'Give an order without a branch its fulfilling branch' })
  assignBranch(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
    @Body(new ZodValidationPipe(assignBranchSchema)) body: AssignBranchInput,
  ) {
    return this.management.assignBranch(actor, brandId, orderId, body);
  }

  @Post(':orderId/delivery')
  @RequirePermission('delivery.assign')
  @ApiOperation({
    summary: 'Assign a rider to deliver the order (or change the rider before departure)',
  })
  assignRider(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
    @Body(new ZodValidationPipe(assignRiderSchema)) body: AssignRiderInput,
  ) {
    return this.management.assignRider(actor, brandId, orderId, body);
  }

  @Post(':orderId/delivery-return')
  @HttpCode(200)
  @RequirePermission('delivery.assign')
  @ApiOperation({ summary: 'A failed delivery that will not be retried: goods back at the branch' })
  markReturned(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
    @Body(new ZodValidationPipe(orderReasonSchema)) body: OrderReasonInput,
  ) {
    return this.management.markReturned(actor, brandId, orderId, body);
  }

  @Post(':orderId/pickup')
  @HttpCode(200)
  @RequirePermission('delivery.update')
  @ApiOperation({ summary: 'Pickup orders: ready for pickup, then picked up' })
  pickup(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
    @Body(new ZodValidationPipe(pickupUpdateSchema)) body: PickupUpdateInput,
  ) {
    return this.management.pickup(actor, brandId, orderId, body);
  }

  @Patch(':orderId/delivery/:assignmentId')
  @RequirePermission('delivery.update')
  @ApiOperation({
    summary: 'Move a delivery assignment: out for delivery, delivered, failed, cancelled',
  })
  updateDelivery(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
    @Param('assignmentId', uuidPipe) assignmentId: string,
    @Body(new ZodValidationPipe(deliveryUpdateSchema)) body: DeliveryUpdateInput,
  ) {
    return this.management.updateDelivery(actor, brandId, orderId, assignmentId, body);
  }
  @Post(':orderId/cancel')
  @HttpCode(200)
  @RequirePermission('orders.cancel')
  @ApiOperation({
    summary: 'Cancel the order, with a reason: holds, stock and coupon use are given back',
  })
  cancel(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
    @Body(new ZodValidationPipe(cancelOrderSchema)) body: CancelOrderInput,
  ) {
    return this.management.cancel(actor, brandId, orderId, body);
  }

  @Post(':orderId/amend')
  @HttpCode(200)
  @RequirePermission('orders.edit')
  @ApiOperation({
    summary: 'Correct contact, recipient, address text or notes before production starts',
  })
  amend(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
    @Body(new ZodValidationPipe(amendOrderSchema)) body: AmendOrderInput,
  ) {
    return this.management.amend(actor, brandId, orderId, body);
  }
}
