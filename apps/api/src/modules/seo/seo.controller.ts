import { Body, Controller, Get, Param, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type SeoEntity,
  type SeoOverrideSave,
  type SeoSettingSave,
  languageCodeSchema,
  seoEntitySchema,
  seoOverrideSaveSchema,
  seoSettingSaveSchema,
  z,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import { SeoChecksService, seoIssueQuery, type SeoIssueQuery } from './seo-checks.service';
import { SeoSettingsService } from './seo-settings.service';

const marketQuery = z.object({ marketId: z.uuid().optional() });
type MarketQuery = z.infer<typeof marketQuery>;
const entityPipe = new ZodValidationPipe(seoEntitySchema);
const languagePipe = new ZodValidationPipe(languageCodeSchema);

@ApiTags('admin-seo')
@Controller({ path: 'admin/brands/:brandId/seo', version: '1' })
export class AdminSeoController {
  constructor(
    private readonly settings: SeoSettingsService,
    private readonly checks: SeoChecksService,
  ) {}

  @Get('settings')
  @RequirePermission('seo.view')
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(marketQuery)) query: MarketQuery,
  ) {
    return this.settings.settings(actor, brandId, query.marketId ?? null);
  }

  @Put('settings/:language')
  @RequirePermission('seo.edit')
  @ApiOperation({ summary: 'Save title templates and brand facts of one language and place' })
  save(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('language', languagePipe) language: string,
    @Query(new ZodValidationPipe(marketQuery)) query: MarketQuery,
    @Body(new ZodValidationPipe(seoSettingSaveSchema)) body: SeoSettingSave,
  ) {
    return this.settings.saveSettings(actor, brandId, query.marketId ?? null, language, body);
  }

  @Get('overrides/:entity/:entityId')
  @RequirePermission('seo.view')
  overrides(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('entity', entityPipe) entity: SeoEntity,
    @Param('entityId', uuidPipe) entityId: string,
  ) {
    return this.settings.overrides(actor, brandId, entity, entityId);
  }

  @Put('overrides/:entity/:entityId/:language')
  @RequirePermission('seo.edit')
  @ApiOperation({ summary: 'Set canonical address, index rules and social picture of one item' })
  saveOverride(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('entity', entityPipe) entity: SeoEntity,
    @Param('entityId', uuidPipe) entityId: string,
    @Param('language', languagePipe) language: string,
    @Body(new ZodValidationPipe(seoOverrideSaveSchema)) body: SeoOverrideSave,
  ) {
    return this.settings.saveOverride(actor, brandId, entity, entityId, language, body);
  }

  @Get('issues')
  @RequirePermission('seo.view')
  @ApiOperation({ summary: 'Content checks of the published site in one language' })
  issues(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(seoIssueQuery)) query: SeoIssueQuery,
  ) {
    return this.checks.issues(actor, brandId, query);
  }
}
