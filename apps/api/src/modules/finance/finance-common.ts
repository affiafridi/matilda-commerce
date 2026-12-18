import { Injectable } from '@nestjs/common';
import { BrandScopedAccess } from '../admin/brand-access';

/**
 * Entry point of every finance call: the money record (ledger), cash on delivery handovers and
 * branch day closes. Permission and brand scope are checked here; branch scope inside each call.
 */
@Injectable()
export class FinanceAccess extends BrandScopedAccess {}
