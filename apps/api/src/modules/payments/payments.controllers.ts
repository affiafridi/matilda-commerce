import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { CartAccessGuard, type CartRequest } from '../carts/cart-access.guard';
import { requireTenant } from '../customer-auth/customer-request-security';
import { RequirePermission, PublicRoute } from '../iam/authorization/decorators';
import { TenantGuard } from '../tenancy/tenant.guard';
import {
  PaymentConfigsService,
  createPaymentConfigBody,
  updatePaymentConfigBody,
} from './payment-configs.service';
import {
  OnlinePaymentsService,
  type StartOnlinePaymentBody,
  startOnlinePaymentBody,
} from './online-payments.service';
import { PaymentsService, recordManualPaymentBody } from './payments.service';

/** Masked payment settings per brand and market (Phase 5 step 5.9). Credentials are never returned. */
@ApiTags('admin-payment-configs')
@Controller({ path: 'admin/brands/:brandId/payment-configs', version: '1' })
export class AdminPaymentConfigsController {
  constructor(private readonly configs: PaymentConfigsService) {}

  @Get()
  @RequirePermission('payments.view')
  @ApiOperation({ summary: 'Payment configurations (every version, credentials masked)' })
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query('marketId', new ZodValidationPipe(z.uuid().optional())) marketId?: string,
  ) {
    return this.configs.list(actor, brandId, marketId);
  }

  @Post()
  @RequirePermission('settings.manage_payments')
  @ApiOperation({
    summary: 'Save a new version of a payment configuration',
    description:
      'Needs a fresh step-up. The previous version of the same provider and market is switched off but kept, so refunds can use the configuration of the original payment.',
  })
  create(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(createPaymentConfigBody))
    body: z.infer<typeof createPaymentConfigBody>,
  ) {
    return this.configs.create(actor, brandId, body);
  }

  @Patch(':id')
  @RequirePermission('settings.manage_payments')
  @ApiOperation({ summary: 'Switch a configuration off' })
  deactivate(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(updatePaymentConfigBody))
    _body: z.infer<typeof updatePaymentConfigBody>,
  ) {
    return this.configs.deactivate(actor, brandId, id);
  }
}

/** Payments on one order, for staff. Full order management is Phase 6 (D5-18). */
@ApiTags('admin-order-payments')
@Controller({ path: 'admin/brands/:brandId/orders/:orderId/payments', version: '1' })
export class AdminOrderPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  @RequirePermission('payments.view')
  @ApiOperation({ summary: 'The order payment and its recorded receipts' })
  history(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
  ) {
    return this.payments.history(actor, brandId, orderId);
  }

  @Post('manual')
  @HttpCode(201)
  @RequirePermission('orders.edit')
  @ApiOperation({
    summary: 'Record a payment received outside the gateway',
    description:
      'Bank transfer, card machine or cash, with a reference. The same idempotency key records it once. A fully paid order is confirmed.',
  })
  record(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
    @Body(new ZodValidationPipe(recordManualPaymentBody))
    body: z.infer<typeof recordManualPaymentBody>,
  ) {
    return this.payments.recordManual(actor, brandId, orderId, body);
  }
}

/** The shopper's side: same access rules as the cart and checkout. */
@ApiTags('checkout')
@PublicRoute()
@UseGuards(TenantGuard, CartAccessGuard)
@Controller({ path: 'checkout/orders/:orderId/payment', version: '1' })
export class CheckoutPaymentController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly online: OnlinePaymentsService,
  ) {}

  @Post('online')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Start an online card payment attempt',
    description:
      'Returns where to send the shopper. The order is confirmed only after the server has verified the result with the provider. Starting again after a failure or expiry makes a new attempt.',
  })
  startOnline(
    @Req() req: CartRequest,
    @Res({ passthrough: true }) res: Response,
    @Param('orderId', uuidPipe) orderId: string,
    @Body(new ZodValidationPipe(startOnlinePaymentBody)) body: StartOnlinePaymentBody,
  ) {
    res.set({ 'Cache-Control': 'no-store', Vary: 'Cookie, Host, X-Forwarded-Host' });
    const tenant = requireTenant(req);
    return this.online.start(
      tenant,
      req.cartIdentity ?? {},
      orderId,
      body,
      `https://${tenant.hostname}/checkout/payment-return`,
    );
  }

  @Post('cod')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Choose cash on delivery',
    description:
      'Allowed per market and delivery zone, up to a ceiling the brand sets. Confirms the order with the payment still due.',
  })
  cod(
    @Req() req: CartRequest,
    @Res({ passthrough: true }) res: Response,
    @Param('orderId', uuidPipe) orderId: string,
  ) {
    res.set({ 'Cache-Control': 'no-store', Vary: 'Cookie, Host, X-Forwarded-Host' });
    return this.payments.payByCod(requireTenant(req), req.cartIdentity ?? {}, orderId);
  }
}
