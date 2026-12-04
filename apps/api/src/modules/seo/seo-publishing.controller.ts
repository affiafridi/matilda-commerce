import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type FeedSave,
  type RobotsSave,
  feedSaveSchema,
  languageCodeSchema,
  robotsSaveSchema,
  z,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import { FeedsService } from './feeds/feeds.service';
import { RobotsService } from './sitemaps/robots.service';

const placeQuery = z.strictObject({ marketId: z.uuid().optional() });
type PlaceQuery = z.infer<typeof placeQuery>;

@ApiTags('admin-seo')
@Controller({ path: 'admin/brands/:brandId/seo/robots', version: '1' })
export class AdminRobotsController {
  constructor(private readonly robots: RobotsService) {}

  @Get()
  @RequirePermission('seo.view')
  get(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(placeQuery)) query: PlaceQuery,
  ) {
    return this.robots.get(actor, brandId, query.marketId ?? null);
  }

  @Put()
  @RequirePermission('seo.publish')
  @ApiOperation({ summary: 'Replace the robots rules of the brand or of one market' })
  save(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(placeQuery)) query: PlaceQuery,
    @Body(new ZodValidationPipe(robotsSaveSchema)) body: RobotsSave,
  ) {
    return this.robots.save(actor, brandId, query.marketId ?? null, body);
  }
}

@ApiTags('admin-seo')
@Controller({ path: 'admin/brands/:brandId/feeds', version: '1' })
export class AdminFeedsController {
  constructor(private readonly feeds: FeedsService) {}

  @Get()
  @RequirePermission('seo.view')
  list(@Actor() actor: AdminActor, @Param('brandId', uuidPipe) brandId: string) {
    return this.feeds.list(actor, brandId);
  }

  @Put(':marketId/:language')
  @RequirePermission('seo.publish')
  @ApiOperation({ summary: 'Switch the product feed of one market and language on or off' })
  save(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('marketId', uuidPipe) marketId: string,
    @Param('language', new ZodValidationPipe(languageCodeSchema)) language: string,
    @Body(new ZodValidationPipe(feedSaveSchema)) body: FeedSave,
  ) {
    return this.feeds.save(actor, brandId, marketId, language, body);
  }

  @Get(':id/runs')
  @RequirePermission('seo.view')
  runs(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.feeds.runs(actor, brandId, id);
  }

  @Post(':id/run')
  @HttpCode(200)
  @RequirePermission('seo.edit')
  @ApiOperation({ summary: 'Rebuild a feed now and report the items left out' })
  run(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.feeds.runNow(actor, brandId, id);
  }
}
