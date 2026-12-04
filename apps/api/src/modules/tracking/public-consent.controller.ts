import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { type ConsentSave, consentSaveSchema, z } from '@matilda/validation';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { PublicRoute } from '../iam/authorization/decorators';
import type { ResolvedTenant } from '../tenancy/tenant-resolver.service';
import { TenantGuard } from '../tenancy/tenant.guard';
import { ConsentService } from './consent.service';

type TenantRequest = Request & { tenant: ResolvedTenant };
const marketQuery = z.strictObject({ market: z.string().trim().min(1).max(40).optional() });
type MarketQuery = z.infer<typeof marketQuery>;

/** The header that carries the random visitor value; it never goes into an address. */
export const VISITOR_HEADER = 'x-consent-visitor';

const privately = (res: Response) =>
  res.set({ 'Cache-Control': 'no-store', Vary: 'Host, X-Forwarded-Host, X-Consent-Visitor' });

@ApiTags('consent')
@PublicRoute()
@UseGuards(TenantGuard)
@Controller({ path: 'consent', version: '1' })
export class PublicConsentController {
  constructor(private readonly consent: ConsentService) {}

  @Get()
  @ApiOperation({ summary: 'The visitor’s latest choice and the tags it allows' })
  read(
    @Req() req: TenantRequest,
    @Res({ passthrough: true }) res: Response,
    @Headers(VISITOR_HEADER) visitorId: string | undefined,
    @Query(new ZodValidationPipe(marketQuery)) query: MarketQuery,
  ) {
    privately(res);
    return this.consent.read(req.tenant, visitorId, query.market);
  }

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Record a choice about analytics and marketing' })
  save(
    @Req() req: TenantRequest,
    @Res({ passthrough: true }) res: Response,
    @Query(new ZodValidationPipe(marketQuery)) query: MarketQuery,
    @Body(new ZodValidationPipe(consentSaveSchema)) body: ConsentSave,
  ) {
    privately(res);
    return this.consent.save(req.tenant, body, query.market);
  }
}
