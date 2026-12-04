import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { AdminBannersController, AdminMenusController } from './banners-menus.controller';
import { BannersService } from './banners.service';
import { BlogCategoriesService } from './blog-categories.service';
import { ContentAccess } from './content-common';
import { ContentPagesService } from './content-pages.service';
import { ContentScheduleJob } from './content-schedule.job';
import { ContentScheduleService } from './content-schedule.service';
import { AdminBlogCategoriesController, AdminContentPagesController } from './content.controller';
import { MenusService } from './menus.service';
import { PublicContentController } from './public/public-content.controller';
import { PublicContentService } from './public/public-content.service';

/**
 * Content (Phase 7, docs/PHASE-7-PLAN.md). Steps 7.3 and 7.4: pages, homepages, landing pages,
 * blog posts and categories, revisions, scheduled publishing, banners and menus. Step 7.5: the
 * public read API for the storefront.
 */
@Module({
  imports: [CatalogModule],
  controllers: [
    PublicContentController,
    AdminContentPagesController,
    AdminBlogCategoriesController,
    AdminBannersController,
    AdminMenusController,
  ],
  providers: [
    ContentAccess,
    ContentPagesService,
    BlogCategoriesService,
    BannersService,
    MenusService,
    ContentScheduleService,
    ContentScheduleJob,
    PublicContentService,
  ],
  exports: [PublicContentService],
})
export class ContentModule {}
