import { Module } from '@nestjs/common';
import { IamModule } from '../iam/iam.module';
import { OrdersAccess } from '../orders/orders.service';
import { DocumentsModule } from '../documents/documents.module';
import { FinanceModule } from '../finance/finance.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { RefundsController } from './refunds.controller';
import { RefundsService } from './refunds.service';

/**
 * Refunds (Phase 6 step 6.8, docs/PHASE-6-PLAN.md): requests, separated approval, processing
 * through the payment provider port, and recorded cash on delivery and manual refunds.
 */
@Module({
  imports: [IamModule, PaymentsModule, NotificationsModule, DocumentsModule, FinanceModule],
  controllers: [RefundsController],
  providers: [OrdersAccess, RefundsService],
  exports: [RefundsService],
})
export class RefundsModule {}
