import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  type CampaignSave,
  type CampaignSchedule,
  type Unsubscribe,
  campaignSaveSchema,
  campaignScheduleSchema,
  unsubscribeSchema,
  type z,
} from '@matilda/validation';
import type { Request } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { PublicRoute, RequirePermission } from '../iam/authorization/decorators';
import type { ResolvedTenant } from '../tenancy/tenant-resolver.service';
import { TenantGuard } from '../tenancy/tenant.guard';
import { CampaignsService, campaignListQuery } from './campaigns.service';
import { UnsubscribeService } from './unsubscribe.service';

@ApiTags('admin-marketing')
@Controller({ path: 'admin/brands/:brandId/campaigns', version: '1' })
export class AdminCampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get()
  @RequirePermission('marketing.view')
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(campaignListQuery)) query: z.infer<typeof campaignListQuery>,
  ) {
    return this.campaigns.list(actor, brandId, query);
  }

  @Get(':id')
  @RequirePermission('marketing.view')
  get(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.campaigns.get(actor, brandId, id);
  }

  @Get(':id/audience')
  @RequirePermission('marketing.view')
  @ApiOperation({ summary: 'How many people the campaign would reach now' })
  audience(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.campaigns.audience(actor, brandId, id);
  }

  @Post()
  @RequirePermission('marketing.edit')
  create(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(campaignSaveSchema)) body: CampaignSave,
  ) {
    return this.campaigns.create(actor, brandId, body);
  }

  @Put(':id')
  @RequirePermission('marketing.edit')
  update(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(campaignSaveSchema)) body: CampaignSave,
  ) {
    return this.campaigns.update(actor, brandId, id, body);
  }

  @Post(':id/test')
  @HttpCode(200)
  @RequirePermission('marketing.edit')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Send the message to yourself only' })
  test(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.campaigns.test(actor, brandId, id);
  }

  @Post(':id/schedule')
  @HttpCode(200)
  @RequirePermission('marketing.send')
  @ApiOperation({ summary: 'Schedule a broadcast, or switch a cart reminder on' })
  schedule(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(campaignScheduleSchema)) body: CampaignSchedule,
  ) {
    return this.campaigns.schedule(actor, brandId, id, body);
  }

  @Post(':id/unschedule')
  @HttpCode(200)
  @RequirePermission('marketing.send')
  unschedule(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.campaigns.unschedule(actor, brandId, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission('marketing.send')
  cancel(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.campaigns.cancel(actor, brandId, id);
  }
}

@ApiTags('marketing')
@PublicRoute()
@UseGuards(TenantGuard)
@Controller({ path: 'unsubscribe', version: '1' })
export class PublicUnsubscribeController {
  constructor(private readonly unsubscribes: UnsubscribeService) {}

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Stop marketing email, using the link from a message' })
  unsubscribe(
    @Req() req: Request & { tenant: ResolvedTenant },
    @Body(new ZodValidationPipe(unsubscribeSchema)) body: Unsubscribe,
  ) {
    return this.unsubscribes.unsubscribe(req.tenant, body.token);
  }
}
