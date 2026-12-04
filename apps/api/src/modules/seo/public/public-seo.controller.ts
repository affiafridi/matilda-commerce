import { Body, Controller, Get, HttpCode, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { type NotFoundReport, notFoundReportSchema, z } from '@matilda/validation';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { PublicRoute } from '../../iam/authorization/decorators';
import type { ResolvedTenant } from '../../tenancy/tenant-resolver.service';
import { TenantGuard } from '../../tenancy/tenant.guard';
import { VisitorPathsService } from '../redirects/visitor-paths.service';
import { PublicSeoService, publicSeoQuery, type PublicSeoQuery } from './public-seo.service';

type TenantRequest = Request & { tenant: ResolvedTenant };
const redirectQuery = z.strictObject({ path: z.string().min(1).max(2000).startsWith('/') });

/** SEO data for the storefront. Brand and market come from the request host. */
@ApiTags('seo')
@PublicRoute()
@UseGuards(TenantGuard)
@Controller({ path: 'seo', version: '1' })
export class PublicSeoController {
  constructor(
    private readonly seo: PublicSeoService,
    private readonly paths: VisitorPathsService,
  ) {}

  @Get('redirect')
  @ApiOperation({ summary: 'Where an address with nothing to show now leads, if anywhere' })
  redirect(
    @Req() req: TenantRequest,
    @Res({ passthrough: true }) res: Response,
    @Query(new ZodValidationPipe(redirectQuery)) query: z.infer<typeof redirectQuery>,
  ) {
    // Every use is counted, so the answer is not cached.
    res.set({ 'Cache-Control': 'no-store', Vary: 'Host, X-Forwarded-Host' });
    return this.paths.redirect(req.tenant.brand.id, query.path);
  }

  @Post('not-found')
  @HttpCode(204)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: 'Note an address that had nothing to show (path only)' })
  notFound(
    @Req() req: TenantRequest,
    @Body(new ZodValidationPipe(notFoundReportSchema)) body: NotFoundReport,
  ) {
    return this.paths.reportMissing(req.tenant.brand.id, body);
  }

  @Get('meta')
  @ApiOperation({ summary: 'Title, canonical, language links and structured data of one page' })
  async meta(
    @Req() req: TenantRequest,
    @Res({ passthrough: true }) res: Response,
    @Query(new ZodValidationPipe(publicSeoQuery)) query: PublicSeoQuery,
  ) {
    const out = await this.seo.meta(req.tenant, query);
    res.set({
      'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
      Vary: 'Host, X-Forwarded-Host',
      'Content-Language': out.language,
    });
    return out;
  }
}
