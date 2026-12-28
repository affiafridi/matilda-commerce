import { Module } from '@nestjs/common';
import { IamModule } from '../iam/iam.module';
import { PaymentsModule } from '../payments/payments.module';
import { CashController } from './cash.controller';
import { CashService } from './cash.service';
import { FinanceModule } from './finance.module';

/**
 * Cash on delivery handovers (Phase 9 step 9.4). Separate from `FinanceModule` because it records
 * payments through `PaymentsModule`, which itself writes the money record through `FinanceModule`.
 */
@Module({
  imports: [IamModule, FinanceModule, PaymentsModule],
  controllers: [CashController],
  providers: [CashService],
})
export class CashModule {}
