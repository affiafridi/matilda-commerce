import { Module } from '@nestjs/common';
import { CustomerSessionGuard } from '../customer-auth/customer-session.guard';
import { CustomerSessionService } from '../customer-auth/customer-session.service';
import { CustomerAddressesController } from './customer-addresses.controller';
import { CustomerAddressesService } from './customer-addresses.service';

/** Saved delivery addresses of signed-in customers (Phase 8 step 9). */
@Module({
  controllers: [CustomerAddressesController],
  providers: [CustomerAddressesService, CustomerSessionGuard, CustomerSessionService],
})
export class CustomerAddressesModule {}
