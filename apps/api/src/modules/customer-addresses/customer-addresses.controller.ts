import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { uuidPipe } from '../admin/admin-common';
import { type RequestWithTenant, requireTenant } from '../customer-auth/customer-request-security';
import { CustomerSessionGuard } from '../customer-auth/customer-session.guard';
import { PublicRoute } from '../iam/authorization/decorators';
import { TenantGuard } from '../tenancy/tenant.guard';
import {
  type AddressBody,
  type AddressPatch,
  CustomerAddressesService,
  addressBody,
  addressPatch,
} from './customer-addresses.service';

const privateHeaders = (res: Response): void => {
  res.set({ 'Cache-Control': 'no-store', Vary: 'Cookie, Host, X-Forwarded-Host' });
};
const who = (req: RequestWithTenant): [string, string] => [
  requireTenant(req).brand.id,
  req.customerSession?.customerId ?? '',
];

/** A signed-in customer's saved addresses: brand from the host, session cookie, CSRF on writes. */
@PublicRoute() // Not a staff route; CustomerSessionGuard authenticates and fails closed with 401.
@ApiTags('customer-addresses')
@UseGuards(TenantGuard, CustomerSessionGuard)
@Controller({ path: 'customer/addresses', version: '1' })
export class CustomerAddressesController {
  constructor(private readonly addresses: CustomerAddressesService) {}

  @Get()
  @ApiOperation({ summary: 'Saved addresses, default first' })
  list(@Req() req: RequestWithTenant, @Res({ passthrough: true }) res: Response) {
    privateHeaders(res);
    return this.addresses.list(...who(req));
  }

  @Post()
  @ApiOperation({ summary: 'Save an address (the first one becomes the default)' })
  create(
    @Req() req: RequestWithTenant,
    @Body(new ZodValidationPipe(addressBody)) body: AddressBody,
  ) {
    return this.addresses.create(...who(req), body);
  }

  @Patch(':id')
  update(
    @Req() req: RequestWithTenant,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(addressPatch)) body: AddressPatch,
  ) {
    return this.addresses.update(...who(req), id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Req() req: RequestWithTenant, @Param('id', uuidPipe) id: string): Promise<void> {
    await this.addresses.remove(...who(req), id);
  }
}
