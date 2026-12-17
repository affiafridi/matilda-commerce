import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { ContentModule } from '../content/content.module';
import { FeedBuilder } from './feeds/feed-builder';
import { FeedJob } from './feeds/feed.job';
import { FeedsService } from './feeds/feeds.service';
import { PublicSeoDocumentsController } from './public/public-documents.controller';
import { PublicSeoController } from './public/public-seo.controller';
import { PublicSeoService } from './public/public-seo.service';
import { NotFoundCleanupJob } from './redirects/not-found-cleanup.job';
import { AdminRedirectsController } from './redirects/redirects.controller';
import { RedirectsService } from './redirects/redirects.service';
import { VisitorPathsService } from './redirects/visitor-paths.service';
import { SeoChecksService } from './seo-checks.service';
import { SeoAccess } from './seo-common';
import { AdminFeedsController, AdminRobotsController } from './seo-publishing.controller';
import { SeoSettingsService } from './seo-settings.service';
import { AdminSeoController } from './seo.controller';
import { RobotsService } from './sitemaps/robots.service';
import { SitemapService } from './sitemaps/sitemap.service';

/**
 * SEO (Phase 7, docs/PHASE-7-PLAN.md). Step 7.6: title templates and brand facts, per item
 * overrides, the content checks and the public metadata route. Step 7.7: redirects and the log of
 * missing addresses. Step 7.8: sitemaps, robots rules and the product feed.
 */
/** Metadata, sitemaps, robots, feeds and redirects (Phase 7). Product addresses are /product/<name>. */
@Module({
  imports: [CatalogModule, ContentModule],
  controllers: [
    AdminSeoController,
    AdminRedirectsController,
    AdminRobotsController,
    AdminFeedsController,
    PublicSeoController,
    PublicSeoDocumentsController,
  ],
  providers: [
    SeoAccess,
    SeoSettingsService,
    SeoChecksService,
    PublicSeoService,
    RedirectsService,
    VisitorPathsService,
    NotFoundCleanupJob,
    RobotsService,
    SitemapService,
    FeedBuilder,
    FeedsService,
    FeedJob,
  ],
})
export class SeoModule {}
