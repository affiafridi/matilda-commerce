import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import { type OverviewQuery, OverviewService, overviewQuery } from './overview.service';

/** The staff Home page figures (admin rebuild step A.3). */
@ApiTags('admin-overview')
@Controller({ path: 'admin/brands/:brandId/overview', version: '1' })
export class OverviewController {
  constructor(private readonly overview: OverviewService) {}

  @Get()
  @RequirePermission('orders.view')
  @ApiOperation({ summary: "The day's figures and work queue, within the caller's branches" })
  get(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(overviewQuery)) query: OverviewQuery,
  ) {
    return this.overview.get(actor, brandId, query);
  }
}
