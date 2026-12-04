import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module';
import { CartAccessGuard } from '../carts/cart-access.guard';
import { CartsModule } from '../carts/carts.module';
import { CustomerSessionService } from '../customer-auth/customer-session.service';
import { InventoryModule } from '../inventory/inventory.module';
import { PricingModule } from '../pricing/pricing.module';
import { OrdersModule } from '../orders/orders.module';
import { TrackingModule } from '../tracking/tracking.module';
import { CheckoutController } from './checkout.controller';
import { ManualOrdersController } from './manual-orders.controller';
import { ManualOrdersService } from './manual-orders.service';
import { CheckoutService } from './checkout.service';
import { OrderRepricingService } from './order-repricing.service';

/**
 * Checkout (Phase 5 step 5.7, docs/PHASE-5-PLAN.md): validates delivery against availability and
 * holds stock and the slot with the reservation service. Order creation joins in step 5.8,
 * and staff-created manual orders in Phase 6 step 6.4.
 */
@Module({
  imports: [
    CartsModule,
    PricingModule,
    AvailabilityModule,
    InventoryModule,
    OrdersModule,
    TrackingModule,
  ],
  controllers: [CheckoutController, ManualOrdersController],
  providers: [
    CheckoutService,
    ManualOrdersService,
    OrderRepricingService,
    CartAccessGuard,
    CustomerSessionService,
  ],
})
export class CheckoutModule {}
