import { Module } from '@nestjs/common';
import { IamModule } from '../iam/iam.module';
import { FinanceController } from './finance.controller';
import { FinanceAccess } from './finance-common';
import { DayCloseService } from './day-close.service';
import { LedgerService } from './ledger.service';

/**
 * Finance (Phase 9, docs/PHASE-9-PLAN.md): the append-only money record written with every payment
 * and refund (D9-01, step 9.3), cash on delivery from rider to branch (D9-05) and branch day close
 * (D9-06). Payments and refunds import this module to write their rows in their own transaction.
 */
@Module({
  imports: [IamModule],
  controllers: [FinanceController],
  providers: [FinanceAccess, LedgerService, DayCloseService],
  exports: [FinanceAccess, LedgerService],
})
export class FinanceModule {}
