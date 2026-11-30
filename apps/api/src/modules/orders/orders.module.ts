import { Module } from '@nestjs/common';
import { AdminOrdersController } from './orders.controller';
import { OrdersAccess, OrdersService } from './orders.service';

/**
 * Orders (Phase 5, docs/PHASE-5-PLAN.md). Orders are created by the checkout module (step 5.8);
 * this module gives staff the read-only list and detail (step 5.12, D5-18). Order management is
 * Phase 6.
 */
@Module({
  controllers: [AdminOrdersController],
  providers: [OrdersAccess, OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
