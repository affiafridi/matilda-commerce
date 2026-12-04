import { Controller, Get, Header, Param, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from '@matilda/validation';
import type { Request } from 'express';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { publicContextQuery } from '../../catalog/public/public-catalog.service';
import { PublicRoute } from '../../iam/authorization/decorators';
import type { ResolvedTenant } from '../../tenancy/tenant-resolver.service';
import { TenantGuard } from '../../tenancy/tenant.guard';
import { FeedsService } from '../feeds/feeds.service';
import { SitemapService } from '../sitemaps/sitemap.service';

type TenantRequest = Request & { tenant: ResolvedTenant };
type ContextQuery = z.infer<typeof publicContextQuery>;

const XML = 'application/xml; charset=utf-8';
const CACHE = 'public, max-age=300, stale-while-revalidate=600';
const VARY = 'Host, X-Forwarded-Host';

/**
 * The files search engines fetch. The storefront serves them from the root of each site; brand and
 * market come from the request host.
 */
@ApiTags('seo')
@PublicRoute()
@UseGuards(TenantGuard)
@Controller({ path: 'seo', version: '1' })
export class PublicSeoDocumentsController {
  constructor(
    private readonly sitemaps: SitemapService,
    private readonly feeds: FeedsService,
  ) {}

  @Get('robots.txt')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @Header('Cache-Control', CACHE)
  @Header('Vary', VARY)
  robots(@Req() req: TenantRequest) {
    return this.sitemaps.robots(req.tenant);
  }

  @Get('sitemap.xml')
  @Header('Content-Type', XML)
  @Header('Cache-Control', CACHE)
  @Header('Vary', VARY)
  @ApiOperation({ summary: 'The sitemap index of this site' })
  index(@Req() req: TenantRequest) {
    return this.sitemaps.index(req.tenant);
  }

  @Get('sitemaps/:name')
  @Header('Content-Type', XML)
  @Header('Cache-Control', CACHE)
  @Header('Vary', VARY)
  file(@Req() req: TenantRequest, @Param('name') name: string) {
    return this.sitemaps.file(req.tenant, name);
  }

  @Get('feed.xml')
  @Header('Content-Type', XML)
  @Header('Cache-Control', CACHE)
  @Header('Vary', VARY)
  @ApiOperation({ summary: 'The product feed of a market and language, when switched on' })
  feed(
    @Req() req: TenantRequest,
    @Query(new ZodValidationPipe(publicContextQuery)) query: ContextQuery,
  ) {
    return this.feeds.read(req.tenant, query);
  }
}
