import { Controller, Get, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { z } from '@matilda/validation';
import { ApiException } from '../../../common/errors/api-exception';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { PublicRoute } from '../../iam/authorization/decorators';
import type { ResolvedTenant } from '../../tenancy/tenant-resolver.service';
import { TenantGuard } from '../../tenancy/tenant.guard';
import {
  PublicContentService,
  publicBannerQuery,
  publicBlogQuery,
  publicContextQuery,
} from './public-content.service';

type TenantRequest = Request & { tenant: ResolvedTenant };
type ContextQuery = z.infer<typeof publicContextQuery>;

const MAX_SLUG = 160;

async function answer<T extends { language: string }>(res: Response, work: Promise<T>): Promise<T> {
  const out = await work;
  res.set({
    'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
    Vary: 'Host, X-Forwarded-Host',
    'Content-Language': out.language,
  });
  return out;
}

/** An address longer than any we store cannot exist, and is not worth a lookup or a cache entry. */
function address(slug: string): string {
  if (slug.length > MAX_SLUG) throw new ApiException(404, 'PAGE_NOT_FOUND', 'Page not found');
  return slug;
}

/**
 * Read-only content for the storefront. The brand and market come from the request host (never
 * from the client) and only what has been published is returned. Rate limited like every route.
 */
@ApiTags('content')
@PublicRoute()
@UseGuards(TenantGuard)
@Controller({ path: 'content', version: '1' })
export class PublicContentController {
  constructor(private readonly content: PublicContentService) {}

  @Get('homepage')
  @ApiOperation({ summary: 'Homepage of the market, or the brand homepage' })
  homepage(
    @Req() req: TenantRequest,
    @Res({ passthrough: true }) res: Response,
    @Query(new ZodValidationPipe(publicContextQuery)) query: ContextQuery,
  ) {
    return answer(res, this.content.homepage(req.tenant, query));
  }

  @Get('pages/:slug')
  @ApiOperation({ summary: 'A published page or landing page by its address' })
  page(
    @Req() req: TenantRequest,
    @Res({ passthrough: true }) res: Response,
    @Param('slug') slug: string,
    @Query(new ZodValidationPipe(publicContextQuery)) query: ContextQuery,
  ) {
    return answer(res, this.content.page(req.tenant, address(slug), query));
  }

  @Get('blog')
  @ApiOperation({ summary: 'Published blog posts, newest first (category filter, paging)' })
  posts(
    @Req() req: TenantRequest,
    @Res({ passthrough: true }) res: Response,
    @Query(new ZodValidationPipe(publicBlogQuery)) query: z.infer<typeof publicBlogQuery>,
  ) {
    return answer(res, this.content.posts(req.tenant, query));
  }

  @Get('blog/:slug')
  @ApiOperation({ summary: 'A published blog post by its address' })
  post(
    @Req() req: TenantRequest,
    @Res({ passthrough: true }) res: Response,
    @Param('slug') slug: string,
    @Query(new ZodValidationPipe(publicContextQuery)) query: ContextQuery,
  ) {
    return answer(res, this.content.post(req.tenant, address(slug), query));
  }

  @Get('blog-categories')
  @ApiOperation({ summary: 'Published blog categories' })
  blogCategories(
    @Req() req: TenantRequest,
    @Res({ passthrough: true }) res: Response,
    @Query(new ZodValidationPipe(publicContextQuery)) query: ContextQuery,
  ) {
    return answer(res, this.content.blogCategories(req.tenant, query));
  }

  @Get('menus')
  @ApiOperation({ summary: 'Published header, footer and mobile menus of the market' })
  menus(
    @Req() req: TenantRequest,
    @Res({ passthrough: true }) res: Response,
    @Query(new ZodValidationPipe(publicContextQuery)) query: ContextQuery,
  ) {
    return answer(res, this.content.menus(req.tenant, query));
  }

  @Get('banners')
  @ApiOperation({ summary: 'Banners of a placement that are live now' })
  banners(
    @Req() req: TenantRequest,
    @Res({ passthrough: true }) res: Response,
    @Query(new ZodValidationPipe(publicBannerQuery)) query: z.infer<typeof publicBannerQuery>,
  ) {
    return answer(res, this.content.banners(req.tenant, query));
  }
}
