import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  BLOG_CATEGORY_ACTIONS,
  CONTENT_KINDS,
  CONTENT_STATUSES,
  type BlogCategoryCreate,
  type BlogCategoryUpdate,
  type ContentPageCreate,
  type ContentPageUpdate,
  type ContentPublish,
  type ContentSchedule,
  blogCategoryCreateSchema,
  blogCategoryUpdateSchema,
  contentPageCreateSchema,
  contentPageUpdateSchema,
  contentPublishSchema,
  contentScheduleSchema,
  languageCodeSchema,
  z,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, pageQuery, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import { BlogCategoriesService } from './blog-categories.service';
import { ContentPagesService } from './content-pages.service';

const listQuery = pageQuery.extend({
  kind: z.enum(CONTENT_KINDS).optional(),
  status: z.enum(CONTENT_STATUSES).optional(),
  marketId: z.uuid().optional(),
  q: z.string().trim().min(1).max(100).optional(),
});
const previewQuery = z.object({ language: languageCodeSchema.default('en') });
const actionSchema = z.enum(BLOG_CATEGORY_ACTIONS);

/** Pages, landing pages, homepages and blog posts of one brand (Phase 7 steps 7.3 and 7.4). */
@ApiTags('admin-content')
@Controller({ path: 'admin/brands/:brandId/content/pages', version: '1' })
export class AdminContentPagesController {
  constructor(private readonly pages: ContentPagesService) {}

  @Get()
  @RequirePermission('cms.view')
  @ApiOperation({ summary: 'Pages and blog posts the staff member may see' })
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(listQuery)) query: z.infer<typeof listQuery>,
  ) {
    return this.pages.list(actor, brandId, query);
  }

  @Post()
  @RequirePermission('cms.edit')
  @ApiOperation({ summary: 'Create a draft page or blog post (English required)' })
  create(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(contentPageCreateSchema)) body: ContentPageCreate,
  ) {
    return this.pages.create(actor, brandId, body);
  }

  @Get(':id')
  @RequirePermission('cms.view')
  get(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.pages.get(actor, brandId, id);
  }

  @Patch(':id')
  @RequirePermission('cms.edit')
  @ApiOperation({
    summary: 'Save the working copy',
    description: 'Names the draft version it started from. The live page does not change.',
  })
  update(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(contentPageUpdateSchema)) body: ContentPageUpdate,
  ) {
    return this.pages.update(actor, brandId, id, body);
  }

  @Get(':id/preview')
  @RequirePermission('cms.view')
  @ApiOperation({ summary: 'The working copy rendered in one language' })
  preview(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Query(new ZodValidationPipe(previewQuery)) query: z.infer<typeof previewQuery>,
  ) {
    return this.pages.preview(actor, brandId, id, query.language);
  }

  @Post(':id/publish')
  @HttpCode(200)
  @RequirePermission('cms.publish')
  @ApiOperation({ summary: 'Publish the working copy now, as a new revision' })
  publish(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(contentPublishSchema)) body: ContentPublish,
  ) {
    return this.pages.publish(actor, brandId, id, body);
  }

  @Post(':id/schedule')
  @HttpCode(200)
  @RequirePermission('cms.publish')
  @ApiOperation({ summary: 'Publish the working copy at a later time' })
  schedule(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(contentScheduleSchema)) body: ContentSchedule,
  ) {
    return this.pages.schedule(actor, brandId, id, body);
  }

  @Post(':id/unpublish')
  @HttpCode(200)
  @RequirePermission('cms.publish')
  unpublish(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.pages.unpublish(actor, brandId, id);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequirePermission('cms.publish')
  archive(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.pages.archive(actor, brandId, id);
  }

  @Post(':id/reopen')
  @HttpCode(200)
  @RequirePermission('cms.publish')
  @ApiOperation({ summary: 'Bring an archived page back as a draft' })
  reopen(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.pages.reopen(actor, brandId, id);
  }

  @Get(':id/revisions')
  @RequirePermission('cms.view')
  revisions(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.pages.revisions(actor, brandId, id);
  }

  @Get(':id/revisions/:revision')
  @RequirePermission('cms.view')
  revision(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Param('revision', ParseIntPipe) revision: number,
  ) {
    return this.pages.revision(actor, brandId, id, revision);
  }

  @Post(':id/revisions/:revision/restore')
  @HttpCode(200)
  @RequirePermission('cms.edit')
  @ApiOperation({ summary: 'Copy an earlier publication back into the working copy' })
  restore(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Param('revision', ParseIntPipe) revision: number,
  ) {
    return this.pages.restore(actor, brandId, id, revision);
  }
}

@ApiTags('admin-content')
@Controller({ path: 'admin/brands/:brandId/content/blog-categories', version: '1' })
export class AdminBlogCategoriesController {
  constructor(private readonly categories: BlogCategoriesService) {}

  @Get()
  @RequirePermission('cms.view')
  list(@Actor() actor: AdminActor, @Param('brandId', uuidPipe) brandId: string) {
    return this.categories.list(actor, brandId);
  }

  @Post()
  @RequirePermission('cms.edit')
  create(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(blogCategoryCreateSchema)) body: BlogCategoryCreate,
  ) {
    return this.categories.create(actor, brandId, body);
  }

  @Patch(':id')
  @RequirePermission('cms.edit')
  update(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(blogCategoryUpdateSchema)) body: BlogCategoryUpdate,
  ) {
    return this.categories.update(actor, brandId, id, body);
  }

  @Post(':id/:action')
  @HttpCode(200)
  @RequirePermission('cms.publish')
  @ApiOperation({ summary: 'publish, unpublish, archive or reopen a category' })
  act(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Param('action', new ZodValidationPipe(actionSchema)) action: z.infer<typeof actionSchema>,
  ) {
    return this.categories.act(actor, brandId, id, action);
  }
}
