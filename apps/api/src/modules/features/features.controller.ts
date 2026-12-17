import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import { type FeatureBody, FeaturesService, featureBody } from './features.service';

@ApiTags('admin-features')
@Controller({ path: 'admin/brands/:brandId/features', version: '1' })
export class FeaturesController {
  constructor(private readonly features: FeaturesService) {}

  @Get()
  @RequirePermission('features.manage')
  list(@Actor() actor: AdminActor, @Param('brandId', uuidPipe) brandId: string) {
    return this.features.list(actor, brandId);
  }

  @Put()
  @RequirePermission('features.manage')
  save(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(featureBody)) body: FeatureBody,
  ) {
    return this.features.save(actor, brandId, body);
  }
}
