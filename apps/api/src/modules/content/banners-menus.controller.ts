import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  BANNER_ACTIONS,
  BANNER_PLACEMENTS,
  CONTENT_STATUSES,
  type BannerCreate,
  type BannerUpdate,
  type MenuLocation,
  type MenuSave,
  bannerCreateSchema,
  bannerUpdateSchema,
  menuLocationSchema,
  menuSaveSchema,
  z,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import { BannersService } from './banners.service';
import { MenusService } from './menus.service';

const bannerQuery = z.object({
  placement: z.enum(BANNER_PLACEMENTS).optional(),
  status: z.enum(CONTENT_STATUSES).optional(),
  marketId: z.uuid().optional(),
});
const marketQuery = z.object({ marketId: z.uuid().optional() });
type MarketQuery = z.infer<typeof marketQuery>;
const actionSchema = z.enum(BANNER_ACTIONS);
const locationPipe = new ZodValidationPipe(menuLocationSchema);

@ApiTags('admin-content')
@Controller({ path: 'admin/brands/:brandId/content/banners', version: '1' })
export class AdminBannersController {
  constructor(private readonly banners: BannersService) {}

  @Get()
  @RequirePermission('cms.view')
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(bannerQuery)) query: z.infer<typeof bannerQuery>,
  ) {
    return this.banners.list(actor, brandId, query);
  }

  @Post()
  @RequirePermission('cms.edit')
  @ApiOperation({ summary: 'Create a draft banner' })
  create(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(bannerCreateSchema)) body: BannerCreate,
  ) {
    return this.banners.create(actor, brandId, body);
  }

  @Get(':id')
  @RequirePermission('cms.view')
  get(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.banners.get(actor, brandId, id);
  }

  @Patch(':id')
  @RequirePermission('cms.edit')
  @ApiOperation({
    summary: 'Change a banner',
    description: 'Changing a published banner also needs cms.publish.',
  })
  update(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(bannerUpdateSchema)) body: BannerUpdate,
  ) {
    return this.banners.update(actor, brandId, id, body);
  }

  @Post(':id/:action')
  @HttpCode(200)
  @RequirePermission('cms.publish')
  @ApiOperation({ summary: 'publish, unpublish, archive or reopen a banner' })
  act(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Param('action', new ZodValidationPipe(actionSchema)) action: z.infer<typeof actionSchema>,
  ) {
    return this.banners.act(actor, brandId, id, action);
  }
}

/** Menus are addressed by place (HEADER, FOOTER, MOBILE) and, optionally, market. */
@ApiTags('admin-content')
@Controller({ path: 'admin/brands/:brandId/content/menus', version: '1' })
export class AdminMenusController {
  constructor(private readonly menus: MenusService) {}

  @Get()
  @RequirePermission('cms.view')
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(marketQuery)) query: MarketQuery,
  ) {
    return this.menus.list(actor, brandId, query.marketId ?? null);
  }

  @Get(':location')
  @RequirePermission('cms.view')
  get(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('location', locationPipe) location: MenuLocation,
    @Query(new ZodValidationPipe(marketQuery)) query: MarketQuery,
  ) {
    return this.menus.get(actor, brandId, location, query.marketId ?? null);
  }

  @Put(':location')
  @RequirePermission('cms.edit')
  @ApiOperation({ summary: 'Save the draft of a menu' })
  save(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('location', locationPipe) location: MenuLocation,
    @Query(new ZodValidationPipe(marketQuery)) query: MarketQuery,
    @Body(new ZodValidationPipe(menuSaveSchema)) body: MenuSave,
  ) {
    return this.menus.save(actor, brandId, location, query.marketId ?? null, body);
  }

  @Post(':location/publish')
  @HttpCode(200)
  @RequirePermission('cms.publish')
  publish(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('location', locationPipe) location: MenuLocation,
    @Query(new ZodValidationPipe(marketQuery)) query: MarketQuery,
  ) {
    return this.menus.publish(actor, brandId, location, query.marketId ?? null);
  }

  @Post(':location/unpublish')
  @HttpCode(200)
  @RequirePermission('cms.publish')
  unpublish(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('location', locationPipe) location: MenuLocation,
    @Query(new ZodValidationPipe(marketQuery)) query: MarketQuery,
  ) {
    return this.menus.unpublish(actor, brandId, location, query.marketId ?? null);
  }
}
