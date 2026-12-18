import { Module } from '@nestjs/common';
import { ReportsAccess } from './reports-common';

/**
 * Reports and exports (Phase 9, docs/PHASE-9-PLAN.md): money, operations and sales reports read
 * from the money record, the frozen order totals and a daily summary (D9-03, D9-08), and CSV
 * exports built in the background (D9-07). Step 9.1 sets up the module; reports follow from 9.6.
 */
@Module({
  providers: [ReportsAccess],
  exports: [ReportsAccess],
})
export class ReportsModule {}
