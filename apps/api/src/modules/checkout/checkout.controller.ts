import {
  Body,
  Controller,
  Delete,
  Headers,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  type CheckoutStartInput,
  type PlaceOrderInput,
  checkoutStartSchema,
  placeOrderSchema,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CartAccessGuard, type CartRequest } from '../carts/cart-access.guard';
import { PublicRoute } from '../iam/authorization/decorators';
import { requireTenant } from '../customer-auth/customer-request-security';
import { TenantGuard } from '../tenancy/tenant.guard';
import { ConsentService } from '../tracking/consent.service';
import { VISITOR_HEADER } from '../tracking/public-consent.controller';
import { CheckoutService } from './checkout.service';

const identityOf = (req: CartRequest) => req.cartIdentity ?? {};

/** Checkout responses are private to the visitor: never stored by a shared cache. */
function privateHeaders(res: Response): void {
  res.set({ 'Cache-Control': 'no-store', Vary: 'Cookie, Host, X-Forwarded-Host' });
}

/**
 * Checkout (Phase 5 step 5.7). Same access rules as the cart: brand and market from the host, the
 * cart found through the customer session or the guest cookie, same-brand origin on every call.
 */
@ApiTags('checkout')
@PublicRoute()
@UseGuards(TenantGuard, CartAccessGuard)
@Controller({ path: 'checkout', version: '1' })
export class CheckoutController {
  constructor(
    private readonly checkout: CheckoutService,
    private readonly consent: ConsentService,
  ) {}

  @Post('start')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Validate the delivery choice and hold the stock and the slot',
    description:
      'Replaces any earlier hold of the cart. Returns the signed quote with the delivery fee and when the hold ends.',
  })
  async start(
    @Req() req: CartRequest,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(checkoutStartSchema)) body: CheckoutStartInput,
  ) {
    privateHeaders(res);
    return this.checkout.start(requireTenant(req), identityOf(req), body);
  }

  @Post('orders')
  @HttpCode(201)
  @ApiOperation({
    summary: 'Place the order (idempotent)',
    description:
      'Prices everything again, checks the hold made at checkout start and writes the order as pending payment. The same idempotency key returns the same order; a changed total is refused with 409 TOTAL_CHANGED.',
  })
  async place(
    @Req() req: CartRequest,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(placeOrderSchema)) body: PlaceOrderInput,
    @Headers(VISITOR_HEADER) visitorId: string | undefined,
  ) {
    privateHeaders(res);
    const tenant = requireTenant(req);
    const result = await this.checkout.placeOrder(tenant, identityOf(req), body);
    // The choice about tags in force when the order was placed decides what may be reported.
    if (!result.replayed) {
      await this.consent.linkOrder(tenant.brand.id, result.order.id, visitorId);
    }
    return result;
  }

  @Post('extend')
  @HttpCode(200)
  @ApiOperation({ summary: 'Give the hold another window (limited)' })
  async extend(@Req() req: CartRequest, @Res({ passthrough: true }) res: Response) {
    privateHeaders(res);
    return this.checkout.extend(requireTenant(req), identityOf(req));
  }

  @Delete()
  @HttpCode(204)
  @ApiOperation({ summary: 'Release the hold' })
  async release(@Req() req: CartRequest, @Res({ passthrough: true }) res: Response) {
    privateHeaders(res);
    await this.checkout.release(requireTenant(req), identityOf(req));
  }
}
