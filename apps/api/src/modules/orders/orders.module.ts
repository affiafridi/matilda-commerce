import { Module } from '@nestjs/common';
import { CustomerSessionGuard } from '../customer-auth/customer-session.guard';
import { CustomerSessionService } from '../customer-auth/customer-session.service';
import { IamModule } from '../iam/iam.module';
import { InventoryModule } from '../inventory/inventory.module';
import { DocumentsModule } from '../documents/documents.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProductionModule } from '../production/production.module';
import { CustomerOrdersController, GuestOrdersController } from './customer-orders.controller';
import { CustomerOrdersService } from './customer-orders.service';
import { DeliveryBoardService } from './delivery-board.service';
import { DeliveryController } from './delivery.controller';
import { OrderManagementService } from './order-management.service';
import { OverviewController } from './overview.controller';
import { OverviewService } from './overview.service';
import { AdminOrdersController } from './orders.controller';
import { OrdersAccess, OrdersService } from './orders.service';

/**
 * Orders (Phase 5, docs/PHASE-5-PLAN.md). Orders are created by the checkout module (step 5.8);
 * this module gives staff the list and detail (step 5.12, D5-18) and, from Phase 6 step 6.3,
 * order management (notes, hold, assignment).
 */
@Module({
  imports: [IamModule, InventoryModule, ProductionModule, NotificationsModule, DocumentsModule],
  controllers: [
    AdminOrdersController,
    DeliveryController,
    OverviewController,
    CustomerOrdersController,
    GuestOrdersController,
  ],
  providers: [
    OrdersAccess,
    OrdersService,
    OrderManagementService,
    DeliveryBoardService,
    OverviewService,
    CustomerOrdersService,
    CustomerSessionService,
    CustomerSessionGuard,
  ],
  exports: [OrdersAccess, OrdersService, OrderManagementService],
})
export class OrdersModule {}
