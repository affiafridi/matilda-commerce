import { Module } from '@nestjs/common';
import { IamModule } from '../iam/iam.module';
import { CustomersController } from './customers.controller';
import { CustomersAccess, CustomersService } from './customers.service';

/** Staff customer list and profile (Phase 6 step 6.11, docs/PHASE-6-PLAN.md). */
@Module({
  imports: [IamModule],
  controllers: [CustomersController],
  providers: [CustomersAccess, CustomersService],
  exports: [CustomersService],
})
export class StaffCustomersModule {}
