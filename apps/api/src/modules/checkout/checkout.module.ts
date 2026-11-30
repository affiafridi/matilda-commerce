import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module';
import { CartAccessGuard } from '../carts/cart-access.guard';
import { CartsModule } from '../carts/carts.module';
import { CustomerSessionService } from '../customer-auth/customer-session.service';
import { InventoryModule } from '../inventory/inventory.module';
import { PricingModule } from '../pricing/pricing.module';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';

/**
 * Checkout (Phase 5 step 5.7, docs/PHASE-5-PLAN.md): validates delivery against availability and
 * holds stock and the slot with the reservation service. Order creation joins in step 5.8.
 */
@Module({
  imports: [CartsModule, PricingModule, AvailabilityModule, InventoryModule],
  controllers: [CheckoutController],
  providers: [CheckoutService, CartAccessGuard, CustomerSessionService],
})
export class CheckoutModule {}
