import { Module } from '@nestjs/common';
import { CartAccessGuard } from '../carts/cart-access.guard';
import { CartsModule } from '../carts/carts.module';
import { CustomerSessionService } from '../customer-auth/customer-session.service';
import { InventoryModule } from '../inventory/inventory.module';
import { DocumentsModule } from '../documents/documents.module';
import { FinanceModule } from '../finance/finance.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProductionModule } from '../production/production.module';
import { CommerceSweepJob } from './commerce-sweep.job';
import { OnlinePaymentsService } from './online-payments.service';
import { PaymentSweepsService } from './payment-sweeps.service';
import { PaymentConfigsService, PaymentsAccess } from './payment-configs.service';
import { PaymentProviders } from './payment-provider';
import {
  AdminOrderPaymentsController,
  AdminPaymentConfigsController,
  CheckoutPaymentController,
} from './payments.controllers';
import { PaymentsService } from './payments.service';

/**
 * Payments (Phase 5 step 5.9, docs/PHASE-5-PLAN.md): the provider interface and registry, encrypted
 * per-brand and per-market configuration, cash on delivery and manual payments. CCAvenue joins in
 * step 5.10 by registering with `PaymentProviders`.
 */
@Module({
  imports: [
    CartsModule,
    InventoryModule,
    ProductionModule,
    NotificationsModule,
    DocumentsModule,
    FinanceModule,
  ],
  controllers: [
    AdminPaymentConfigsController,
    AdminOrderPaymentsController,
    CheckoutPaymentController,
  ],
  providers: [
    PaymentsAccess,
    PaymentProviders,
    PaymentConfigsService,
    PaymentsService,
    OnlinePaymentsService,
    PaymentSweepsService,
    CommerceSweepJob,
    CartAccessGuard,
    CustomerSessionService,
  ],
  exports: [PaymentProviders, PaymentConfigsService, PaymentsService, OnlinePaymentsService],
})
export class PaymentsModule {}
