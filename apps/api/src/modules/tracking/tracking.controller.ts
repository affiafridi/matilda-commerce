import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type TrackingConfigSave,
  type TrackingEnable,
  trackingConfigSaveSchema,
  trackingEnableSchema,
  z,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import { TrackingConfigService } from './tracking-config.service';

const placeQuery = z.strictObject({ marketId: z.uuid().optional() });

@ApiTags('admin-tracking')
@Controller({ path: 'admin/brands/:brandId/tracking', version: '1' })
export class AdminTrackingController {
  constructor(private readonly configs: TrackingConfigService) {}

  @Get()
  @RequirePermission('tracking.view')
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(placeQuery)) query: z.infer<typeof placeQuery>,
  ) {
    return this.configs.list(actor, brandId, query.marketId ?? null);
  }

  @Post()
  @RequirePermission('tracking.manage')
  @ApiOperation({ summary: 'Save a new version of the settings; secrets are never returned' })
  create(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(trackingConfigSaveSchema)) body: TrackingConfigSave,
  ) {
    return this.configs.create(actor, brandId, body);
  }

  @Patch(':id')
  @RequirePermission('tracking.manage')
  @ApiOperation({ summary: 'Switch a stored version on or off' })
  enable(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(trackingEnableSchema)) body: TrackingEnable,
  ) {
    return this.configs.setEnabled(actor, brandId, id, body.enabled);
  }
}
