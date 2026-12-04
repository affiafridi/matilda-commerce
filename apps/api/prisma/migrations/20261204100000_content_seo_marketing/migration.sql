-- CreateEnum
CREATE TYPE "ContentKind" AS ENUM ('PAGE', 'LANDING', 'HOMEPAGE', 'BLOG_POST');

-- CreateEnum
CREATE TYPE "ContentStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "BannerPlacement" AS ENUM ('HOME_HERO', 'HOME_STRIP', 'CATEGORY_TOP', 'ANNOUNCEMENT');

-- CreateEnum
CREATE TYPE "MenuLocation" AS ENUM ('HEADER', 'FOOTER', 'MOBILE');

-- CreateEnum
CREATE TYPE "SeoEntity" AS ENUM ('PRODUCT', 'CATEGORY', 'COLLECTION', 'PAGE');

-- CreateEnum
CREATE TYPE "RedirectSource" AS ENUM ('MANUAL', 'SLUG_CHANGE', 'IMPORT');

-- CreateEnum
CREATE TYPE "FeedChannel" AS ENUM ('GOOGLE_MERCHANT');

-- CreateEnum
CREATE TYPE "FeedRunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "ServerEventTarget" AS ENUM ('META_CAPI', 'GA4');

-- CreateEnum
CREATE TYPE "ServerEventStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'DEAD', 'SKIPPED');

-- CreateEnum
CREATE TYPE "CampaignKind" AS ENUM ('BROADCAST', 'ABANDONED_CART');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'SENDING', 'SENT', 'CANCELLED', 'FAILED');

-- CreateEnum
CREATE TYPE "CampaignSendStatus" AS ENUM ('PENDING', 'SENT', 'SKIPPED', 'FAILED');

-- CreateEnum
CREATE TYPE "SuppressionReason" AS ENUM ('UNSUBSCRIBE', 'BOUNCE', 'COMPLAINT');

-- CreateTable
CREATE TABLE "content_page" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "market_id" UUID,
    "kind" "ContentKind" NOT NULL,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "sections" JSONB NOT NULL DEFAULT '[]',
    "blog_category_id" UUID,
    "author_name" TEXT,
    "cover_media_id" UUID,
    "publish_at" TIMESTAMPTZ,
    "unpublish_at" TIMESTAMPTZ,
    "published_revision" INTEGER,
    "draft_version" INTEGER NOT NULL DEFAULT 1,
    "created_by_staff_id" UUID NOT NULL,
    "updated_by_staff_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "content_page_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_page_translation" (
    "brand_id" UUID NOT NULL,
    "page_id" UUID NOT NULL,
    "language" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT,
    "excerpt" TEXT,
    "seo_title" TEXT,
    "seo_description" TEXT,

    CONSTRAINT "content_page_translation_pkey" PRIMARY KEY ("page_id","language")
);

-- CreateTable
CREATE TABLE "content_revision" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "page_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "published_by_staff_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_revision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_route" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "market_id" UUID,
    "language" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "kind" "ContentKind" NOT NULL,
    "page_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,

    CONSTRAINT "content_route_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_category" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "blog_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_category_translation" (
    "brand_id" UUID NOT NULL,
    "blog_category_id" UUID NOT NULL,
    "language" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,

    CONSTRAINT "blog_category_translation_pkey" PRIMARY KEY ("blog_category_id","language")
);

-- CreateTable
CREATE TABLE "banner" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "market_id" UUID,
    "placement" "BannerPlacement" NOT NULL,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "starts_at" TIMESTAMPTZ,
    "ends_at" TIMESTAMPTZ,
    "media_asset_id" UUID NOT NULL,
    "mobile_media_asset_id" UUID,
    "link" JSONB,
    "created_by_staff_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "banner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "banner_translation" (
    "brand_id" UUID NOT NULL,
    "banner_id" UUID NOT NULL,
    "language" TEXT NOT NULL,
    "heading" TEXT,
    "subheading" TEXT,
    "link_label" TEXT,

    CONSTRAINT "banner_translation_pkey" PRIMARY KEY ("banner_id","language")
);

-- CreateTable
CREATE TABLE "menu" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "market_id" UUID,
    "location" "MenuLocation" NOT NULL,
    "draft_items" JSONB NOT NULL DEFAULT '[]',
    "published_items" JSONB,
    "published_at" TIMESTAMPTZ,
    "published_by_staff_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "menu_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seo_setting" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "market_id" UUID,
    "language" TEXT NOT NULL,
    "title_templates" JSONB NOT NULL DEFAULT '{}',
    "default_description" TEXT,
    "organization" JSONB,
    "robots_rules" JSONB NOT NULL DEFAULT '[]',
    "updated_by_staff_id" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "seo_setting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seo_override" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "entity" "SeoEntity" NOT NULL,
    "entity_id" UUID NOT NULL,
    "language" TEXT NOT NULL,
    "canonical_path" TEXT,
    "no_index" BOOLEAN NOT NULL DEFAULT false,
    "no_follow" BOOLEAN NOT NULL DEFAULT false,
    "image_media_id" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "seo_override_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "redirect" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "from_path" TEXT NOT NULL,
    "to_target" TEXT NOT NULL,
    "status" INTEGER NOT NULL DEFAULT 301,
    "source" "RedirectSource" NOT NULL DEFAULT 'MANUAL',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "hits" INTEGER NOT NULL DEFAULT 0,
    "last_hit_at" TIMESTAMPTZ,
    "created_by_staff_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "redirect_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "not_found_hit" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "path" TEXT NOT NULL,
    "referrer_host" TEXT,
    "hits" INTEGER NOT NULL DEFAULT 1,
    "first_seen_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_redirect_id" UUID,

    CONSTRAINT "not_found_hit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_config" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "market_id" UUID NOT NULL,
    "language" TEXT NOT NULL,
    "channel" "FeedChannel" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "options" JSONB NOT NULL DEFAULT '{}',
    "updated_by_staff_id" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "feed_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_run" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "feed_config_id" UUID NOT NULL,
    "status" "FeedRunStatus" NOT NULL DEFAULT 'RUNNING',
    "item_count" INTEGER NOT NULL DEFAULT 0,
    "skipped_count" INTEGER NOT NULL DEFAULT 0,
    "problems" JSONB NOT NULL DEFAULT '[]',
    "storage_key" TEXT,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ,

    CONSTRAINT "feed_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tracking_config" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "market_id" UUID,
    "version" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "public_ids" JSONB NOT NULL DEFAULT '{}',
    "secrets_ciphertext" TEXT,
    "created_by_staff_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tracking_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_record" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "visitor_id" TEXT NOT NULL,
    "customer_id" UUID,
    "analytics" BOOLEAN NOT NULL,
    "marketing" BOOLEAN NOT NULL,
    "policy_version" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_consent" (
    "brand_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "consent_record_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_consent_pkey" PRIMARY KEY ("order_id")
);

-- CreateTable
CREATE TABLE "server_event" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "target" "ServerEventTarget" NOT NULL,
    "event" TEXT NOT NULL,
    "status" "ServerEventStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "sent_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "server_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "market_id" UUID,
    "kind" "CampaignKind" NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'EMAIL',
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "name" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "audience" JSONB NOT NULL DEFAULT '{}',
    "delay_hours" INTEGER,
    "scheduled_at" TIMESTAMPTZ,
    "created_by_staff_id" UUID NOT NULL,
    "sent_by_staff_id" UUID,
    "started_at" TIMESTAMPTZ,
    "finished_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_send" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "cart_id" UUID,
    "recipient" TEXT,
    "status" "CampaignSendStatus" NOT NULL DEFAULT 'PENDING',
    "skip_reason" TEXT,
    "error" TEXT,
    "sent_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_send_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_suppression" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "email_hash" TEXT NOT NULL,
    "reason" "SuppressionReason" NOT NULL,
    "campaign_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_suppression_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "content_page_market_id_brand_id_idx" ON "content_page"("market_id", "brand_id");

-- CreateIndex
CREATE INDEX "content_page_blog_category_id_brand_id_idx" ON "content_page"("blog_category_id", "brand_id");

-- CreateIndex
CREATE INDEX "content_page_cover_media_id_brand_id_idx" ON "content_page"("cover_media_id", "brand_id");

-- CreateIndex
CREATE INDEX "content_page_brand_id_kind_status_idx" ON "content_page"("brand_id", "kind", "status");

-- CreateIndex
CREATE INDEX "content_page_status_publish_at_idx" ON "content_page"("status", "publish_at");

-- CreateIndex
CREATE UNIQUE INDEX "content_page_id_brand_id_key" ON "content_page"("id", "brand_id");

-- CreateIndex
CREATE INDEX "content_page_translation_page_id_brand_id_idx" ON "content_page_translation"("page_id", "brand_id");

-- CreateIndex
CREATE INDEX "content_page_translation_brand_id_language_slug_idx" ON "content_page_translation"("brand_id", "language", "slug");

-- CreateIndex
CREATE INDEX "content_revision_page_id_brand_id_idx" ON "content_revision"("page_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "content_revision_page_id_revision_key" ON "content_revision"("page_id", "revision");

-- CreateIndex
CREATE INDEX "content_route_market_id_brand_id_idx" ON "content_route"("market_id", "brand_id");

-- CreateIndex
CREATE INDEX "content_route_page_id_brand_id_idx" ON "content_route"("page_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "content_route_page_id_language_key" ON "content_route"("page_id", "language");

-- CreateIndex
CREATE INDEX "blog_category_brand_id_sort_order_idx" ON "blog_category"("brand_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "blog_category_id_brand_id_key" ON "blog_category"("id", "brand_id");

-- CreateIndex
CREATE INDEX "blog_category_translation_blog_category_id_brand_id_idx" ON "blog_category_translation"("blog_category_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "blog_category_translation_brand_id_language_slug_key" ON "blog_category_translation"("brand_id", "language", "slug");

-- CreateIndex
CREATE INDEX "banner_market_id_brand_id_idx" ON "banner"("market_id", "brand_id");

-- CreateIndex
CREATE INDEX "banner_media_asset_id_brand_id_idx" ON "banner"("media_asset_id", "brand_id");

-- CreateIndex
CREATE INDEX "banner_mobile_media_asset_id_brand_id_idx" ON "banner"("mobile_media_asset_id", "brand_id");

-- CreateIndex
CREATE INDEX "banner_brand_id_placement_status_idx" ON "banner"("brand_id", "placement", "status");

-- CreateIndex
CREATE UNIQUE INDEX "banner_id_brand_id_key" ON "banner"("id", "brand_id");

-- CreateIndex
CREATE INDEX "banner_translation_banner_id_brand_id_idx" ON "banner_translation"("banner_id", "brand_id");

-- CreateIndex
CREATE INDEX "menu_market_id_brand_id_idx" ON "menu"("market_id", "brand_id");

-- CreateIndex
CREATE INDEX "menu_brand_id_location_idx" ON "menu"("brand_id", "location");

-- CreateIndex
CREATE INDEX "seo_setting_market_id_brand_id_idx" ON "seo_setting"("market_id", "brand_id");

-- CreateIndex
CREATE INDEX "seo_setting_brand_id_language_idx" ON "seo_setting"("brand_id", "language");

-- CreateIndex
CREATE INDEX "seo_override_image_media_id_brand_id_idx" ON "seo_override"("image_media_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "seo_override_brand_id_entity_entity_id_language_key" ON "seo_override"("brand_id", "entity", "entity_id", "language");

-- CreateIndex
CREATE INDEX "redirect_brand_id_to_target_idx" ON "redirect"("brand_id", "to_target");

-- CreateIndex
CREATE UNIQUE INDEX "redirect_id_brand_id_key" ON "redirect"("id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "redirect_brand_id_from_path_key" ON "redirect"("brand_id", "from_path");

-- CreateIndex
CREATE INDEX "not_found_hit_resolved_redirect_id_brand_id_idx" ON "not_found_hit"("resolved_redirect_id", "brand_id");

-- CreateIndex
CREATE INDEX "not_found_hit_brand_id_hits_idx" ON "not_found_hit"("brand_id", "hits");

-- CreateIndex
CREATE UNIQUE INDEX "not_found_hit_brand_id_path_key" ON "not_found_hit"("brand_id", "path");

-- CreateIndex
CREATE INDEX "feed_config_market_id_brand_id_idx" ON "feed_config"("market_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "feed_config_id_brand_id_key" ON "feed_config"("id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "feed_config_brand_id_market_id_language_channel_key" ON "feed_config"("brand_id", "market_id", "language", "channel");

-- CreateIndex
CREATE INDEX "feed_run_feed_config_id_brand_id_idx" ON "feed_run"("feed_config_id", "brand_id");

-- CreateIndex
CREATE INDEX "feed_run_feed_config_id_started_at_idx" ON "feed_run"("feed_config_id", "started_at");

-- CreateIndex
CREATE INDEX "tracking_config_market_id_brand_id_idx" ON "tracking_config"("market_id", "brand_id");

-- CreateIndex
CREATE INDEX "tracking_config_brand_id_enabled_idx" ON "tracking_config"("brand_id", "enabled");

-- CreateIndex
CREATE INDEX "consent_record_brand_id_visitor_id_created_at_idx" ON "consent_record"("brand_id", "visitor_id", "created_at");

-- CreateIndex
CREATE INDEX "consent_record_customer_id_brand_id_idx" ON "consent_record"("customer_id", "brand_id");

-- CreateIndex
CREATE INDEX "consent_record_created_at_idx" ON "consent_record"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "consent_record_id_brand_id_key" ON "consent_record"("id", "brand_id");

-- CreateIndex
CREATE INDEX "order_consent_consent_record_id_brand_id_idx" ON "order_consent"("consent_record_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_consent_order_id_brand_id_key" ON "order_consent"("order_id", "brand_id");

-- CreateIndex
CREATE INDEX "server_event_order_id_brand_id_idx" ON "server_event"("order_id", "brand_id");

-- CreateIndex
CREATE INDEX "server_event_status_next_attempt_at_idx" ON "server_event"("status", "next_attempt_at");

-- CreateIndex
CREATE UNIQUE INDEX "server_event_brand_id_order_id_target_event_key" ON "server_event"("brand_id", "order_id", "target", "event");

-- CreateIndex
CREATE INDEX "campaign_market_id_brand_id_idx" ON "campaign"("market_id", "brand_id");

-- CreateIndex
CREATE INDEX "campaign_brand_id_status_created_at_idx" ON "campaign"("brand_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "campaign_status_scheduled_at_idx" ON "campaign"("status", "scheduled_at");

-- CreateIndex
CREATE UNIQUE INDEX "campaign_id_brand_id_key" ON "campaign"("id", "brand_id");

-- CreateIndex
CREATE INDEX "campaign_send_campaign_id_brand_id_idx" ON "campaign_send"("campaign_id", "brand_id");

-- CreateIndex
CREATE INDEX "campaign_send_campaign_id_status_idx" ON "campaign_send"("campaign_id", "status");

-- CreateIndex
CREATE INDEX "campaign_send_customer_id_brand_id_idx" ON "campaign_send"("customer_id", "brand_id");

-- CreateIndex
CREATE INDEX "campaign_send_cart_id_brand_id_idx" ON "campaign_send"("cart_id", "brand_id");

-- CreateIndex
CREATE INDEX "marketing_suppression_campaign_id_brand_id_idx" ON "marketing_suppression"("campaign_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_suppression_brand_id_email_hash_key" ON "marketing_suppression"("brand_id", "email_hash");

-- AddForeignKey
ALTER TABLE "content_page" ADD CONSTRAINT "content_page_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_page" ADD CONSTRAINT "content_page_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_page" ADD CONSTRAINT "content_page_blog_category_id_brand_id_fkey" FOREIGN KEY ("blog_category_id", "brand_id") REFERENCES "blog_category"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_page" ADD CONSTRAINT "content_page_cover_media_id_brand_id_fkey" FOREIGN KEY ("cover_media_id", "brand_id") REFERENCES "media_asset"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_page_translation" ADD CONSTRAINT "content_page_translation_page_id_brand_id_fkey" FOREIGN KEY ("page_id", "brand_id") REFERENCES "content_page"("id", "brand_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_revision" ADD CONSTRAINT "content_revision_page_id_brand_id_fkey" FOREIGN KEY ("page_id", "brand_id") REFERENCES "content_page"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_route" ADD CONSTRAINT "content_route_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_route" ADD CONSTRAINT "content_route_page_id_brand_id_fkey" FOREIGN KEY ("page_id", "brand_id") REFERENCES "content_page"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_category" ADD CONSTRAINT "blog_category_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_category_translation" ADD CONSTRAINT "blog_category_translation_blog_category_id_brand_id_fkey" FOREIGN KEY ("blog_category_id", "brand_id") REFERENCES "blog_category"("id", "brand_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "banner" ADD CONSTRAINT "banner_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "banner" ADD CONSTRAINT "banner_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "banner" ADD CONSTRAINT "banner_media_asset_id_brand_id_fkey" FOREIGN KEY ("media_asset_id", "brand_id") REFERENCES "media_asset"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "banner" ADD CONSTRAINT "banner_mobile_media_asset_id_brand_id_fkey" FOREIGN KEY ("mobile_media_asset_id", "brand_id") REFERENCES "media_asset"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "banner_translation" ADD CONSTRAINT "banner_translation_banner_id_brand_id_fkey" FOREIGN KEY ("banner_id", "brand_id") REFERENCES "banner"("id", "brand_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu" ADD CONSTRAINT "menu_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu" ADD CONSTRAINT "menu_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_setting" ADD CONSTRAINT "seo_setting_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_setting" ADD CONSTRAINT "seo_setting_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_override" ADD CONSTRAINT "seo_override_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_override" ADD CONSTRAINT "seo_override_image_media_id_brand_id_fkey" FOREIGN KEY ("image_media_id", "brand_id") REFERENCES "media_asset"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "redirect" ADD CONSTRAINT "redirect_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "not_found_hit" ADD CONSTRAINT "not_found_hit_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "not_found_hit" ADD CONSTRAINT "not_found_hit_resolved_redirect_id_brand_id_fkey" FOREIGN KEY ("resolved_redirect_id", "brand_id") REFERENCES "redirect"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_config" ADD CONSTRAINT "feed_config_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_run" ADD CONSTRAINT "feed_run_feed_config_id_brand_id_fkey" FOREIGN KEY ("feed_config_id", "brand_id") REFERENCES "feed_config"("id", "brand_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracking_config" ADD CONSTRAINT "tracking_config_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracking_config" ADD CONSTRAINT "tracking_config_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_record" ADD CONSTRAINT "consent_record_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_record" ADD CONSTRAINT "consent_record_customer_id_brand_id_fkey" FOREIGN KEY ("customer_id", "brand_id") REFERENCES "customer"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_consent" ADD CONSTRAINT "order_consent_order_id_brand_id_fkey" FOREIGN KEY ("order_id", "brand_id") REFERENCES "customer_order"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_consent" ADD CONSTRAINT "order_consent_consent_record_id_brand_id_fkey" FOREIGN KEY ("consent_record_id", "brand_id") REFERENCES "consent_record"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "server_event" ADD CONSTRAINT "server_event_order_id_brand_id_fkey" FOREIGN KEY ("order_id", "brand_id") REFERENCES "customer_order"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_send" ADD CONSTRAINT "campaign_send_campaign_id_brand_id_fkey" FOREIGN KEY ("campaign_id", "brand_id") REFERENCES "campaign"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_send" ADD CONSTRAINT "campaign_send_customer_id_brand_id_fkey" FOREIGN KEY ("customer_id", "brand_id") REFERENCES "customer"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_send" ADD CONSTRAINT "campaign_send_cart_id_brand_id_fkey" FOREIGN KEY ("cart_id", "brand_id") REFERENCES "cart"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_suppression" ADD CONSTRAINT "marketing_suppression_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_suppression" ADD CONSTRAINT "marketing_suppression_campaign_id_brand_id_fkey" FOREIGN KEY ("campaign_id", "brand_id") REFERENCES "campaign"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Everything below is written by hand (docs/PHASE-7-SCHEMA-DRAFT.md): checks, partial and expression
-- indexes, state machines, publishing rules, redirect safety, consent gating and row-level security.

-- Language codes -----------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['content_page_translation', 'content_route', 'blog_category_translation',
    'banner_translation', 'seo_setting', 'seo_override', 'feed_config', 'campaign']
  LOOP
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK ("language" ~ ''^[a-z]{2,3}(-[A-Z]{2})?$'')', t, t || '_language_format');
  END LOOP;
END $$;

-- Content ------------------------------------------------------------------------------------------
ALTER TABLE "content_page"
  ADD CONSTRAINT "content_page_sections_list" CHECK (jsonb_typeof("sections") = 'array' AND jsonb_array_length(
    CASE WHEN jsonb_typeof("sections") = 'array' THEN "sections" ELSE '[]'::jsonb END) <= 30),
  ADD CONSTRAINT "content_page_blog_fields" CHECK ("kind" = 'BLOG_POST'
    OR ("blog_category_id" IS NULL AND "author_name" IS NULL AND "cover_media_id" IS NULL)),
  ADD CONSTRAINT "content_page_schedule_order" CHECK ("publish_at" IS NULL OR "unpublish_at" IS NULL OR "unpublish_at" > "publish_at"),
  ADD CONSTRAINT "content_page_scheduled_has_time" CHECK ("status" <> 'SCHEDULED' OR "publish_at" IS NOT NULL),
  ADD CONSTRAINT "content_page_live_has_revision" CHECK ("status" NOT IN ('PUBLISHED', 'SCHEDULED') OR "published_revision" IS NOT NULL),
  ADD CONSTRAINT "content_page_versions" CHECK ("draft_version" >= 1 AND ("published_revision" IS NULL OR "published_revision" >= 1));
-- One homepage per brand and market, and one for all markets; an archived one no longer counts.
CREATE UNIQUE INDEX "content_page_one_market_homepage" ON "content_page" ("brand_id", "market_id")
  WHERE "kind" = 'HOMEPAGE' AND "status" <> 'ARCHIVED' AND "market_id" IS NOT NULL;
CREATE UNIQUE INDEX "content_page_one_brand_homepage" ON "content_page" ("brand_id")
  WHERE "kind" = 'HOMEPAGE' AND "status" <> 'ARCHIVED' AND "market_id" IS NULL;

ALTER TABLE "content_page_translation"
  ADD CONSTRAINT "content_page_translation_title" CHECK (length(btrim("title")) > 0);
ALTER TABLE "content_revision"
  ADD CONSTRAINT "content_revision_number" CHECK ("revision" >= 1),
  ADD CONSTRAINT "content_revision_snapshot_object" CHECK (jsonb_typeof("snapshot") = 'object');
ALTER TABLE "content_route"
  ADD CONSTRAINT "content_route_no_homepage" CHECK ("kind" <> 'HOMEPAGE'),
  ADD CONSTRAINT "content_route_slug" CHECK (length("slug") > 0),
  ADD CONSTRAINT "content_route_revision_fkey" FOREIGN KEY ("page_id", "revision")
    REFERENCES "content_revision" ("page_id", "revision") ON DELETE RESTRICT;
-- Pages and landing pages share one address space, blog posts have their own.
CREATE UNIQUE INDEX "content_route_address" ON "content_route"
  ("brand_id", COALESCE("market_id", '00000000-0000-0000-0000-000000000000'::uuid), "language", (("kind" = 'BLOG_POST')), "slug");

-- A page starts as a draft and keeps its kind; a live page points at a revision that exists.
CREATE FUNCTION content_assert_page() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW."status" <> 'DRAFT' THEN
    RAISE EXCEPTION 'A page starts as a draft' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW."kind" <> OLD."kind" OR NEW."brand_id" <> OLD."brand_id") THEN
    RAISE EXCEPTION 'A page keeps its brand and kind' USING ERRCODE = '23514';
  END IF;
  IF NEW."status" IN ('PUBLISHED', 'SCHEDULED') AND NEW."published_revision" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "content_revision" WHERE "page_id" = NEW."id" AND "revision" = NEW."published_revision") THEN
    RAISE EXCEPTION 'A live page needs the revision it publishes' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "content_page_check" BEFORE INSERT OR UPDATE ON "content_page"
  FOR EACH ROW EXECUTE FUNCTION content_assert_page();

CREATE FUNCTION content_assert_route() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "content_page" p WHERE p."id" = NEW."page_id" AND p."kind" = NEW."kind"
                   AND p."status" IN ('PUBLISHED', 'SCHEDULED')) THEN
    RAISE EXCEPTION 'An address belongs to a published or scheduled page of the same kind' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "content_route_check" BEFORE INSERT OR UPDATE ON "content_route"
  FOR EACH ROW EXECUTE FUNCTION content_assert_route();

-- Banners and menus --------------------------------------------------------------------------------
ALTER TABLE "banner"
  ADD CONSTRAINT "banner_schedule_order" CHECK ("starts_at" IS NULL OR "ends_at" IS NULL OR "ends_at" > "starts_at"),
  ADD CONSTRAINT "banner_link_object" CHECK ("link" IS NULL OR jsonb_typeof("link") = 'object');
ALTER TABLE "menu"
  ADD CONSTRAINT "menu_items_lists" CHECK (jsonb_typeof("draft_items") = 'array'
    AND ("published_items" IS NULL OR jsonb_typeof("published_items") = 'array')),
  ADD CONSTRAINT "menu_publication" CHECK (("published_items" IS NULL) = ("published_at" IS NULL)
    AND ("published_items" IS NULL) = ("published_by_staff_id" IS NULL));
CREATE UNIQUE INDEX "menu_one_per_place" ON "menu"
  ("brand_id", COALESCE("market_id", '00000000-0000-0000-0000-000000000000'::uuid), "location");

-- SEO ----------------------------------------------------------------------------------------------
ALTER TABLE "seo_setting"
  ADD CONSTRAINT "seo_setting_json" CHECK (jsonb_typeof("title_templates") = 'object'
    AND ("organization" IS NULL OR jsonb_typeof("organization") = 'object') AND jsonb_typeof("robots_rules") = 'array');
CREATE UNIQUE INDEX "seo_setting_one_per_place" ON "seo_setting"
  ("brand_id", COALESCE("market_id", '00000000-0000-0000-0000-000000000000'::uuid), "language");

ALTER TABLE "seo_override"
  ADD CONSTRAINT "seo_override_canonical_path" CHECK ("canonical_path" IS NULL OR "canonical_path" ~ '^/(?!/)[^\s\\]*$');

-- The overridden item must be one of the brand's own: there is no foreign key for four targets.
CREATE FUNCTION seo_assert_override_target() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE found_it boolean;
BEGIN
  found_it := CASE NEW."entity"
    WHEN 'PRODUCT' THEN EXISTS (SELECT 1 FROM "product" WHERE "id" = NEW."entity_id" AND "brand_id" = NEW."brand_id")
    WHEN 'CATEGORY' THEN EXISTS (SELECT 1 FROM "category" WHERE "id" = NEW."entity_id" AND "brand_id" = NEW."brand_id")
    WHEN 'COLLECTION' THEN EXISTS (SELECT 1 FROM "collection" WHERE "id" = NEW."entity_id" AND "brand_id" = NEW."brand_id")
    WHEN 'PAGE' THEN EXISTS (SELECT 1 FROM "content_page" WHERE "id" = NEW."entity_id" AND "brand_id" = NEW."brand_id")
  END;
  IF NOT found_it THEN
    RAISE EXCEPTION 'The SEO override must point at an item of the same brand' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "seo_override_target" BEFORE INSERT OR UPDATE ON "seo_override"
  FOR EACH ROW EXECUTE FUNCTION seo_assert_override_target();

-- Redirects ----------------------------------------------------------------------------------------
ALTER TABLE "redirect"
  ADD CONSTRAINT "redirect_from_path" CHECK ("from_path" ~ '^/(?!/)[^\s\\?#]*$'),
  ADD CONSTRAINT "redirect_target" CHECK ("to_target" ~ '^/(?!/)[^\s\\]*$' OR "to_target" ~* '^https://[^\s\\]+$'),
  ADD CONSTRAINT "redirect_status_code" CHECK ("status" IN (301, 302)),
  ADD CONSTRAINT "redirect_not_itself" CHECK ("from_path" <> "to_target"),
  ADD CONSTRAINT "redirect_hits" CHECK ("hits" >= 0);

-- No loops and no run of more than 5 active redirects. Writes of one brand are serialised so two
-- editors cannot close a loop between them.
CREATE FUNCTION seo_assert_redirect_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  next_path text := NEW."to_target";
  found_target text;
  downstream integer := 0;
  upstream integer;
BEGIN
  IF NOT NEW."active" THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('redirect:' || NEW."brand_id"::text, 0));
  LOOP
    IF next_path = NEW."from_path" THEN
      RAISE EXCEPTION 'This redirect would make a loop' USING ERRCODE = '23514';
    END IF;
    SELECT "to_target" INTO found_target FROM "redirect"
     WHERE "brand_id" = NEW."brand_id" AND "from_path" = next_path AND "active" AND "id" <> NEW."id";
    EXIT WHEN NOT FOUND;
    downstream := downstream + 1;
    EXIT WHEN downstream >= 5;
    next_path := found_target;
  END LOOP;
  WITH RECURSIVE up(path, depth) AS (
    SELECT NEW."from_path", 0
    UNION ALL
    SELECT r."from_path", up.depth + 1 FROM "redirect" r JOIN up ON r."to_target" = up.path
     WHERE r."brand_id" = NEW."brand_id" AND r."active" AND r."id" <> NEW."id" AND up.depth < 5
  )
  SELECT max(depth) INTO upstream FROM up;
  IF upstream + 1 + downstream > 5 THEN
    RAISE EXCEPTION 'This redirect would make a chain longer than 5' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "redirect_chain" BEFORE INSERT OR UPDATE OF "from_path", "to_target", "active" ON "redirect"
  FOR EACH ROW EXECUTE FUNCTION seo_assert_redirect_chain();

ALTER TABLE "not_found_hit"
  ADD CONSTRAINT "not_found_hit_path" CHECK ("path" ~ '^/[^\s?#]*$' AND length("path") <= 500),
  ADD CONSTRAINT "not_found_hit_referrer_host" CHECK ("referrer_host" IS NULL OR "referrer_host" ~ '^[A-Za-z0-9.-]{1,253}$'),
  ADD CONSTRAINT "not_found_hit_count" CHECK ("hits" >= 1);

-- Feeds --------------------------------------------------------------------------------------------
ALTER TABLE "feed_config"
  ADD CONSTRAINT "feed_config_options_object" CHECK (jsonb_typeof("options") = 'object');
ALTER TABLE "feed_run"
  ADD CONSTRAINT "feed_run_counts" CHECK ("item_count" >= 0 AND "skipped_count" >= 0),
  ADD CONSTRAINT "feed_run_problems_list" CHECK (jsonb_typeof("problems") = 'array'),
  ADD CONSTRAINT "feed_run_finished" CHECK (("status" = 'RUNNING') = ("finished_at" IS NULL));

-- Tracking -----------------------------------------------------------------------------------------
ALTER TABLE "tracking_config"
  ADD CONSTRAINT "tracking_config_version" CHECK ("version" >= 1),
  ADD CONSTRAINT "tracking_config_public_ids_object" CHECK (jsonb_typeof("public_ids") = 'object');
CREATE UNIQUE INDEX "tracking_config_version_per_place" ON "tracking_config"
  ("brand_id", COALESCE("market_id", '00000000-0000-0000-0000-000000000000'::uuid), "version");
CREATE UNIQUE INDEX "tracking_config_one_enabled" ON "tracking_config"
  ("brand_id", COALESCE("market_id", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "enabled";

CREATE FUNCTION tracking_freeze_config() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - 'enabled') IS DISTINCT FROM (to_jsonb(OLD) - 'enabled') THEN
    RAISE EXCEPTION 'A tracking configuration version cannot be edited; add a new version' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "tracking_config_frozen" BEFORE UPDATE ON "tracking_config"
  FOR EACH ROW EXECUTE FUNCTION tracking_freeze_config();

-- Consent ------------------------------------------------------------------------------------------
ALTER TABLE "consent_record"
  ADD CONSTRAINT "consent_record_visitor" CHECK (length("visitor_id") BETWEEN 16 AND 128),
  ADD CONSTRAINT "consent_record_policy" CHECK (length("policy_version") BETWEEN 1 AND 40);

-- Consent is evidence: never edited. The only delete is the retention function below.
CREATE FUNCTION tracking_forbid_consent_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.consent_retention', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER "consent_record_no_row_change" BEFORE UPDATE OR DELETE ON "consent_record"
  FOR EACH ROW EXECUTE FUNCTION tracking_forbid_consent_change();

-- Removes consent records older than 13 months that no order refers to. Platform scope only; runs as
-- the table owner because the runtime role has no DELETE here.
CREATE FUNCTION tracking_purge_consent() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE removed integer;
BEGIN
  IF NOT app_is_platform() THEN
    RAISE EXCEPTION 'Consent retention runs with platform scope only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM set_config('app.consent_retention', 'on', true);
  DELETE FROM "consent_record" c WHERE c."created_at" < now() - interval '13 months'
     AND NOT EXISTS (SELECT 1 FROM "order_consent" o WHERE o."consent_record_id" = c."id");
  GET DIAGNOSTICS removed = ROW_COUNT;
  PERFORM set_config('app.consent_retention', '', true);
  RETURN removed;
END $$;
REVOKE ALL ON FUNCTION tracking_purge_consent() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tracking_purge_consent() TO matilda_app;

-- Server events: consent at purchase time to create, the visitor's latest choice to send ------------
ALTER TABLE "server_event"
  ADD CONSTRAINT "server_event_name" CHECK (length("event") BETWEEN 1 AND 60),
  ADD CONSTRAINT "server_event_attempts" CHECK ("attempts" >= 0);

CREATE FUNCTION tracking_assert_server_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE linked record; latest record;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."brand_id" <> OLD."brand_id" OR NEW."order_id" <> OLD."order_id" OR NEW."target" <> OLD."target"
       OR NEW."event" <> OLD."event" THEN
      RAISE EXCEPTION 'A server event keeps its order, target and name' USING ERRCODE = '23514';
    END IF;
    IF NOT (NEW."status" = 'SENDING' AND OLD."status" <> 'SENDING') THEN
      RETURN NEW;
    END IF;
  ELSIF NEW."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'A server event starts as pending' USING ERRCODE = '23514';
  END IF;
  SELECT c."brand_id", c."visitor_id", c."analytics", c."marketing" INTO linked
    FROM "order_consent" o JOIN "consent_record" c ON c."id" = o."consent_record_id" WHERE o."order_id" = NEW."order_id";
  IF NOT FOUND OR NOT (CASE NEW."target" WHEN 'GA4' THEN linked."analytics" ELSE linked."marketing" END) THEN
    RAISE EXCEPTION 'The order has no consent for this target' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    SELECT "analytics", "marketing" INTO latest FROM "consent_record"
     WHERE "brand_id" = linked."brand_id" AND "visitor_id" = linked."visitor_id"
     ORDER BY "created_at" DESC, "id" DESC LIMIT 1;
    IF NOT (CASE NEW."target" WHEN 'GA4' THEN latest."analytics" ELSE latest."marketing" END) THEN
      RAISE EXCEPTION 'The visitor has since withdrawn consent for this target' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "server_event_consent" BEFORE INSERT OR UPDATE ON "server_event"
  FOR EACH ROW EXECUTE FUNCTION tracking_assert_server_event();

-- Campaigns ----------------------------------------------------------------------------------------
ALTER TABLE "campaign"
  ADD CONSTRAINT "campaign_email_only" CHECK ("channel" = 'EMAIL'),
  ADD CONSTRAINT "campaign_text" CHECK (length("name") BETWEEN 1 AND 120 AND length("subject") BETWEEN 1 AND 160
    AND length("body") BETWEEN 1 AND 20000),
  ADD CONSTRAINT "campaign_audience_object" CHECK (jsonb_typeof("audience") = 'object'),
  ADD CONSTRAINT "campaign_delay" CHECK (("kind" = 'ABANDONED_CART') = ("delay_hours" IS NOT NULL)
    AND ("delay_hours" IS NULL OR "delay_hours" BETWEEN 1 AND 168)),
  ADD CONSTRAINT "campaign_scheduled_has_time" CHECK ("status" <> 'SCHEDULED' OR "scheduled_at" IS NOT NULL),
  ADD CONSTRAINT "campaign_sender" CHECK ("status" IN ('DRAFT', 'CANCELLED') OR "sent_by_staff_id" IS NOT NULL);
CREATE UNIQUE INDEX "campaign_one_active_reminder" ON "campaign"
  ("brand_id", COALESCE("market_id", '00000000-0000-0000-0000-000000000000'::uuid), "language")
  WHERE "kind" = 'ABANDONED_CART' AND "status" IN ('SCHEDULED', 'SENDING');

CREATE FUNCTION marketing_assert_campaign() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE frozen text[] := ARRAY['brand_id', 'market_id', 'kind', 'channel', 'language', 'subject', 'body', 'audience', 'delay_hours'];
  k text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'A campaign starts as a draft' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."kind" <> OLD."kind" OR NEW."brand_id" <> OLD."brand_id" THEN
    RAISE EXCEPTION 'A campaign keeps its brand and kind' USING ERRCODE = '23514';
  END IF;
  IF OLD."status" NOT IN ('DRAFT', 'SCHEDULED') THEN
    FOREACH k IN ARRAY frozen LOOP
      IF (to_jsonb(NEW) -> k) IS DISTINCT FROM (to_jsonb(OLD) -> k) THEN
        RAISE EXCEPTION 'A campaign that has started cannot change its content or audience' USING ERRCODE = '23514';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "campaign_check" BEFORE INSERT OR UPDATE ON "campaign"
  FOR EACH ROW EXECUTE FUNCTION marketing_assert_campaign();

ALTER TABLE "campaign_send"
  ADD CONSTRAINT "campaign_send_skip_reason" CHECK ("status" <> 'SKIPPED' OR "skip_reason" IS NOT NULL),
  ADD CONSTRAINT "campaign_send_sent_time" CHECK (("status" = 'SENT') = ("sent_at" IS NOT NULL));
CREATE UNIQUE INDEX "campaign_send_once_per_customer" ON "campaign_send" ("campaign_id", "customer_id") WHERE "cart_id" IS NULL;
CREATE UNIQUE INDEX "campaign_send_once_per_cart" ON "campaign_send" ("brand_id", "cart_id") WHERE "cart_id" IS NOT NULL;

-- Nobody is written to without recorded marketing consent, checked when queued and when sent.
CREATE FUNCTION marketing_assert_send() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  c record;
  keep text[] := ARRAY['status', 'skip_reason', 'error', 'sent_at', 'recipient'];
  consented boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" NOT IN ('PENDING', 'SKIPPED') THEN
      RAISE EXCEPTION 'A message starts as pending or skipped' USING ERRCODE = '23514';
    END IF;
    SELECT "kind" INTO c FROM "campaign" WHERE "id" = NEW."campaign_id";
    IF (c."kind" = 'ABANDONED_CART') <> (NEW."cart_id" IS NOT NULL) THEN
      RAISE EXCEPTION 'Only a cart reminder names a cart, and it always does' USING ERRCODE = '23514';
    END IF;
    IF NEW."cart_id" IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM "cart" WHERE "id" = NEW."cart_id" AND "customer_id" = NEW."customer_id") THEN
      RAISE EXCEPTION 'A reminder goes to the customer who owns the cart' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF (to_jsonb(NEW) - keep) IS DISTINCT FROM (to_jsonb(OLD) - keep) THEN
      RAISE EXCEPTION 'A message keeps its campaign, customer and cart' USING ERRCODE = '23514';
    END IF;
    IF NEW."recipient" IS DISTINCT FROM OLD."recipient"
       AND NOT (OLD."status" IN ('SENT', 'SKIPPED') AND NEW."recipient" IS NULL) THEN
      RAISE EXCEPTION 'The address can only be cleared after the message is finished' USING ERRCODE = '23514';
    END IF;
    IF NEW."status" = OLD."status" OR NEW."status" NOT IN ('PENDING', 'SENT') THEN
      RETURN NEW;
    END IF;
  END IF;
  IF NEW."status" IN ('PENDING', 'SENT') THEN
    SELECT "marketing_consent" INTO consented FROM "customer" WHERE "id" = NEW."customer_id";
    IF NOT COALESCE(consented, false) THEN
      RAISE EXCEPTION 'The customer has not consented to marketing' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "campaign_send_check" BEFORE INSERT OR UPDATE ON "campaign_send"
  FOR EACH ROW EXECUTE FUNCTION marketing_assert_send();

ALTER TABLE "marketing_suppression"
  ADD CONSTRAINT "marketing_suppression_hash" CHECK ("email_hash" ~ '^[0-9a-f]{64}$');

-- State machines (the same lists as @matilda/validation) -------------------------------------------
CREATE FUNCTION phase7_transition_ok(machine text, from_state text, to_state text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT to_state = ANY (COALESCE(CASE machine
    WHEN 'content' THEN CASE from_state
      WHEN 'DRAFT' THEN ARRAY['SCHEDULED', 'PUBLISHED', 'ARCHIVED']
      WHEN 'SCHEDULED' THEN ARRAY['DRAFT', 'PUBLISHED', 'ARCHIVED']
      WHEN 'PUBLISHED' THEN ARRAY['DRAFT', 'ARCHIVED']
      WHEN 'ARCHIVED' THEN ARRAY['DRAFT']
    END
    WHEN 'campaign' THEN CASE from_state
      WHEN 'DRAFT' THEN ARRAY['SCHEDULED', 'SENDING', 'CANCELLED']
      WHEN 'SCHEDULED' THEN ARRAY['DRAFT', 'SENDING', 'CANCELLED']
      WHEN 'SENDING' THEN ARRAY['SENT', 'FAILED', 'CANCELLED']
      WHEN 'FAILED' THEN ARRAY['SENDING', 'CANCELLED']
    END
    WHEN 'campaign_send' THEN CASE from_state
      WHEN 'PENDING' THEN ARRAY['SENT', 'SKIPPED', 'FAILED']
      WHEN 'FAILED' THEN ARRAY['PENDING', 'SKIPPED']
    END
    WHEN 'server_event' THEN CASE from_state
      WHEN 'PENDING' THEN ARRAY['SENDING', 'SKIPPED']
      WHEN 'SENDING' THEN ARRAY['SENT', 'FAILED']
      WHEN 'FAILED' THEN ARRAY['SENDING', 'DEAD', 'SKIPPED']
    END
    WHEN 'feed_run' THEN CASE from_state
      WHEN 'RUNNING' THEN ARRAY['SUCCEEDED', 'FAILED']
    END
  END, ARRAY[]::text[]))
$$;

CREATE FUNCTION phase7_assert_transition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_v text := to_jsonb(OLD) ->> 'status'; new_v text := to_jsonb(NEW) ->> 'status';
BEGIN
  IF old_v IS DISTINCT FROM new_v AND NOT phase7_transition_ok(TG_ARGV[0], old_v, new_v) THEN
    RAISE EXCEPTION 'A % cannot change from % to %', TG_ARGV[0], old_v, new_v USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "content_page_status_transition" BEFORE UPDATE OF "status" ON "content_page"
  FOR EACH ROW EXECUTE FUNCTION phase7_assert_transition('content');
CREATE TRIGGER "blog_category_status_transition" BEFORE UPDATE OF "status" ON "blog_category"
  FOR EACH ROW EXECUTE FUNCTION phase7_assert_transition('content');
CREATE TRIGGER "banner_status_transition" BEFORE UPDATE OF "status" ON "banner"
  FOR EACH ROW EXECUTE FUNCTION phase7_assert_transition('content');
CREATE TRIGGER "campaign_status_transition" BEFORE UPDATE OF "status" ON "campaign"
  FOR EACH ROW EXECUTE FUNCTION phase7_assert_transition('campaign');
CREATE TRIGGER "campaign_send_status_transition" BEFORE UPDATE OF "status" ON "campaign_send"
  FOR EACH ROW EXECUTE FUNCTION phase7_assert_transition('campaign_send');
CREATE TRIGGER "server_event_status_transition" BEFORE UPDATE OF "status" ON "server_event"
  FOR EACH ROW EXECUTE FUNCTION phase7_assert_transition('server_event');
CREATE TRIGGER "feed_run_status_transition" BEFORE UPDATE OF "status" ON "feed_run"
  FOR EACH ROW EXECUTE FUNCTION phase7_assert_transition('feed_run');

-- Append-only tables and tables whose rows are never deleted ---------------------------------------
CREATE TRIGGER "content_revision_no_row_change" BEFORE UPDATE OR DELETE ON "content_revision"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_row_change();
CREATE TRIGGER "order_consent_no_row_change" BEFORE UPDATE OR DELETE ON "order_consent"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_row_change();
CREATE TRIGGER "marketing_suppression_no_row_change" BEFORE UPDATE OR DELETE ON "marketing_suppression"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_row_change();
REVOKE UPDATE, DELETE ON "content_revision", "consent_record", "order_consent", "marketing_suppression" FROM matilda_app;
REVOKE DELETE ON "content_page", "blog_category", "banner", "redirect", "tracking_config", "server_event",
  "campaign", "campaign_send" FROM matilda_app;

-- Row-level security on every new table (all 22 are brand-keyed) -----------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'content_page', 'content_page_translation', 'content_revision', 'content_route', 'blog_category',
    'blog_category_translation', 'banner', 'banner_translation', 'menu', 'seo_setting', 'seo_override',
    'redirect', 'not_found_hit', 'feed_config', 'feed_run', 'tracking_config', 'consent_record',
    'order_consent', 'server_event', 'campaign', 'campaign_send', 'marketing_suppression']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING ("brand_id" = ANY (app_brand_ids()) OR app_is_platform()) WITH CHECK ("brand_id" = ANY (app_brand_ids()) OR app_is_platform())',
      t || '_scope', t);
  END LOOP;
END $$;
