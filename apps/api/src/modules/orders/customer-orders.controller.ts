import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { type GuestOrderLookupInput, guestOrderLookupSchema, z } from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { uuidPipe } from '../admin/admin-common';
import {
  type RequestWithTenant,
  assertSameBrandOrigin,
  requireTenant,
} from '../customer-auth/customer-request-security';
import { CustomerSessionGuard } from '../customer-auth/customer-session.guard';
import { sendPrintable } from '../documents/documents.controller';
import { DocumentsService } from '../documents/documents.service';
import { PublicRoute } from '../iam/authorization/decorators';
import { TenantResolver } from '../tenancy/tenant-resolver.service';
import { TenantGuard } from '../tenancy/tenant.guard';
import { CustomerOrdersService } from './customer-orders.service';

const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
type PageQuery = z.infer<typeof pageQuery>;

/** Order answers are private to the person asking: never stored by a shared cache. */
const privateHeaders = (res: Response): void => {
  res.set({ 'Cache-Control': 'no-store', Vary: 'Cookie, Host, X-Forwarded-Host' });
};

/** A signed-in customer's own orders: brand from the host, session cookie of that brand. */
@PublicRoute() // Not a staff route; CustomerSessionGuard authenticates and fails closed with 401.
@ApiTags('customer-orders')
@UseGuards(TenantGuard, CustomerSessionGuard)
@Controller({ path: 'customer/orders', version: '1' })
export class CustomerOrdersController {
  constructor(
    private readonly orders: CustomerOrdersService,
    private readonly documents: DocumentsService,
  ) {}

  @Get()
  @ApiOperation({ summary: "The signed-in customer's orders, newest first" })
  list(
    @Req() req: RequestWithTenant,
    @Res({ passthrough: true }) res: Response,
    @Query(new ZodValidationPipe(pageQuery)) query: PageQuery,
  ) {
    privateHeaders(res);
    return this.orders.list(
      requireTenant(req).brand.id,
      req.customerSession?.customerId ?? '',
      query.page,
      query.limit,
    );
  }

  @Get(':orderId')
  @ApiOperation({ summary: 'One of the signed-in customer’s own orders' })
  get(
    @Req() req: RequestWithTenant,
    @Res({ passthrough: true }) res: Response,
    @Param('orderId', uuidPipe) orderId: string,
  ) {
    privateHeaders(res);
    return this.orders.get(
      requireTenant(req).brand.id,
      req.customerSession?.customerId ?? '',
      orderId,
    );
  }

  @Get(':orderId/documents')
  @ApiOperation({ summary: 'Invoices, receipts and credit notes of one of their own orders' })
  documentsOf(
    @Req() req: RequestWithTenant,
    @Res({ passthrough: true }) res: Response,
    @Param('orderId', uuidPipe) orderId: string,
  ) {
    privateHeaders(res);
    return this.documents.forCustomer(
      requireTenant(req).brand.id,
      req.customerSession?.customerId ?? '',
      orderId,
    );
  }

  @Get(':orderId/documents/:documentId/print')
  @ApiOperation({ summary: 'The printable page of one of their own documents' })
  async printDocument(
    @Req() req: RequestWithTenant,
    @Res() res: Response,
    @Param('orderId', uuidPipe) orderId: string,
    @Param('documentId', uuidPipe) documentId: string,
  ): Promise<void> {
    const html = await this.documents.printForCustomer(
      requireTenant(req).brand.id,
      req.customerSession?.customerId ?? '',
      orderId,
      documentId,
    );
    sendPrintable(res, html);
  }
}

/** A guest finds their order with its number and the email used (D6-13). Strictly rate limited. */
@PublicRoute() // Proof is the order number plus the order's email; TenantGuard fixes the brand.
@ApiTags('customer-orders')
@UseGuards(TenantGuard)
@Controller({ path: 'orders', version: '1' })
export class GuestOrdersController {
  constructor(
    private readonly orders: CustomerOrdersService,
    private readonly resolver: TenantResolver,
  ) {}

  @Post('lookup')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Find a guest order by its number and email',
    description:
      'Answers 404 the same way for an unknown number, a wrong email and an order of a registered customer.',
  })
  async lookup(
    @Req() req: RequestWithTenant,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(guestOrderLookupSchema)) body: GuestOrderLookupInput,
  ) {
    await assertSameBrandOrigin(req, this.resolver);
    privateHeaders(res);
    return this.orders.lookup(requireTenant(req).brand.id, body);
  }
}
