import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import {
  type DeliveryBoardQuery,
  DeliveryBoardService,
  deliveryBoardQuery,
} from './delivery-board.service';

/** Delivery board for dispatch and a rider's own list (Phase 6 step 6.7). */
@ApiTags('admin-delivery')
@Controller({ path: 'admin/brands/:brandId/delivery', version: '1' })
export class DeliveryController {
  constructor(private readonly board: DeliveryBoardService) {}

  @Get('board')
  @RequirePermission('delivery.view')
  @ApiOperation({ summary: 'Delivery assignments of the brand within the actor scope' })
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(deliveryBoardQuery)) query: DeliveryBoardQuery,
  ) {
    return this.board.board(actor, brandId, query);
  }

  @Get('mine')
  @RequirePermission('delivery.update')
  @ApiOperation({ summary: 'The signed-in rider’s open trips' })
  mine(@Actor() actor: AdminActor, @Param('brandId', uuidPipe) brandId: string) {
    return this.board.mine(actor, brandId);
  }
}
