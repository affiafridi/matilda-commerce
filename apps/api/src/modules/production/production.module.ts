import { Module } from '@nestjs/common';
import { IamModule } from '../iam/iam.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { OrdersAccess } from '../orders/orders.service';
import { ProductionController } from './production.controller';
import { ProductionService } from './production.service';

/**
 * Production (Phase 6 step 6.6, docs/PHASE-6-PLAN.md): tasks planned from confirmed orders, the
 * branch board and the focused task view, status updates and assignment.
 */
@Module({
  imports: [IamModule, NotificationsModule],
  controllers: [ProductionController],
  providers: [OrdersAccess, ProductionService],
  exports: [ProductionService],
})
export class ProductionModule {}
