import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import { type OrderListQuery, OrdersService, orderListQuery } from './orders.service';

/** Read-only orders for staff (Phase 5 step 5.12). Management is Phase 6. */
@ApiTags('admin-orders')
@Controller({ path: 'admin/brands/:brandId/orders', version: '1' })
export class AdminOrdersController {
  constructor(private readonly orders: OrdersService) {}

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
}
