import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type RedirectInput,
  type RedirectUpdate,
  redirectSchema,
  redirectUpdateSchema,
  type z,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../../admin/admin-common';
import { RequirePermission } from '../../iam/authorization/decorators';
import { RedirectsService, notFoundListQuery, redirectListQuery } from './redirects.service';

@ApiTags('admin-seo')
@Controller({ path: 'admin/brands/:brandId/redirects', version: '1' })
export class AdminRedirectsController {
  constructor(private readonly redirects: RedirectsService) {}

  @Get()
  @RequirePermission('seo.view')
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(redirectListQuery)) query: z.infer<typeof redirectListQuery>,
  ) {
    return this.redirects.list(actor, brandId, query);
  }

  @Get('not-found')
  @RequirePermission('seo.view')
  @ApiOperation({ summary: 'Addresses visitors asked for that had nothing to show' })
  missing(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(notFoundListQuery)) query: z.infer<typeof notFoundListQuery>,
  ) {
    return this.redirects.missing(actor, brandId, query);
  }

  @Post()
  @RequirePermission('seo.edit')
  create(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(redirectSchema)) body: RedirectInput,
  ) {
    return this.redirects.create(actor, brandId, body);
  }

  @Patch(':id')
  @RequirePermission('seo.edit')
  @ApiOperation({ summary: 'Change a redirect or switch it off' })
  update(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(redirectUpdateSchema)) body: RedirectUpdate,
  ) {
    return this.redirects.update(actor, brandId, id, body);
  }
}
