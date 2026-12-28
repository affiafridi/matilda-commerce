import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type ReportFilter,
  type ReportKey,
  reportFilterSchema,
  reportKeySchema,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor } from '../admin/admin-common';
import { AuthenticatedStaff } from '../iam/authorization/decorators';
import { AllBrandsReportsService } from './all-brands.service';

/**
 * A report over every brand (D9-04). The service checks that the person holds the report's
 * permission over the whole of every brand; the route only needs a signed-in staff member.
 */
@ApiTags('admin-reports')
@Controller({ path: 'admin/reports', version: '1' })
export class AllBrandsReportsController {
  constructor(private readonly allBrands: AllBrandsReportsService) {}

  @Get(':report')
  @AuthenticatedStaff()
  @ApiOperation({ summary: 'One report over every brand, per brand and added up per currency' })
  report(
    @Actor() actor: AdminActor,
    @Param('report', new ZodValidationPipe(reportKeySchema)) report: ReportKey,
    @Query(new ZodValidationPipe(reportFilterSchema)) filter: ReportFilter,
  ) {
    return this.allBrands.report(actor, report, filter);
  }
}
