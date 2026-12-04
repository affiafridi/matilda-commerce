# Phase 7 Step 7.2: Content, SEO and Marketing Schema Draft

**Status: APPROVED by the owner on 2026-12-04 ("Approve, migrate"), with section 11 and the recommended answers in section 12. Implemented in migration `content_seo_marketing`; differences from this text are in section 14.**

Decisions this draft relies on: D7-02 (content belongs to one brand), D7-03 (draft and publish with revisions), D7-04 (fixed section blocks), D7-05 (structured rich text), D7-06 and D7-07 (URLs and redirects), D7-08 and D7-09 (consent and server events), D7-10 and D7-12 (campaigns and abandoned carts), D7-13 (existing media library).

## 1. Rules that apply to every table below

1. **Brand column on every row**, composite keys `(id, brand_id)` against cross-brand links. All 22 new tables are brand-keyed.
2. **Forced row-level security**, one policy per table: `USING (brand_id = ANY (app_brand_ids()) OR app_is_platform())` with the same `WITH CHECK`. Market scope is checked by the API on top. A row with `market_id = null` applies to every market of the brand; only brand-level staff may write it.
3. **Append-only history**: `content_revision`, `consent_record`, `order_consent` and `marketing_suppression` reject `UPDATE` and `DELETE` by trigger, and the app role has those privileges revoked. The one exception is the retention of unused consent records (section 7).
4. **Status columns** are enums matching `@matilda/validation` (`content.ts`, `marketing.ts`); a test compares the lists and the allowed transitions, which triggers also enforce.
5. IDs UUIDv7, instants `timestamptz`, `snake_case` through `@map`. JSON columns are validated by the shared schemas before writing; the database checks only their outer type.
6. **Audit**: every staff change writes an audit row in the same transaction. Tracking secrets never appear in it.

## 2. Enums

```prisma
enum ContentKind        { PAGE LANDING HOMEPAGE BLOG_POST }
enum ContentStatus      { DRAFT SCHEDULED PUBLISHED ARCHIVED }
enum BannerPlacement    { HOME_HERO HOME_STRIP CATEGORY_TOP ANNOUNCEMENT }
enum MenuLocation       { HEADER FOOTER MOBILE }
enum SeoEntity          { PRODUCT CATEGORY COLLECTION PAGE }
enum RedirectSource     { MANUAL SLUG_CHANGE IMPORT }
enum FeedChannel        { GOOGLE_MERCHANT }
enum FeedRunStatus      { RUNNING SUCCEEDED FAILED }
enum ServerEventTarget  { META_CAPI GA4 }
enum ServerEventStatus  { PENDING SENDING SENT FAILED DEAD SKIPPED }
enum CampaignKind       { BROADCAST ABANDONED_CART }
enum CampaignStatus     { DRAFT SCHEDULED SENDING SENT CANCELLED FAILED }
enum CampaignSendStatus { PENDING SENT SKIPPED FAILED }
```

## 3. Content

```prisma
model ContentPage {                 // the working copy; the public never reads it
  id; brandId; marketId?            // null = all markets
  kind ContentKind
  status ContentStatus @default(DRAFT)
  sections Json @default("[]")      // pageSectionsSchema, at most 30
  blogCategoryId?; authorName?; coverMediaId?    // blog posts only (check)
  publishAt?; unpublishAt?          // end after start (check)
  publishedRevision Int?            // what the public sees
  draftVersion Int @default(1)      // optimistic lock between two editors
  createdByStaffId; updatedByStaffId; createdAt; updatedAt
}
model ContentPageTranslation {      // @@id([pageId, language])
  brandId; pageId; language
  title; slug; excerpt?; seoTitle?; seoDescription?
}
model ContentRevision {             // append-only; one row per publish or schedule
  id; brandId; pageId; revision Int
  snapshot Json                     // sections, translations and SEO exactly as published
  publishedByStaffId; createdAt
  @@unique([pageId, revision])
}
model ContentRoute {                // the live addresses, rewritten at publish and unpublish
  id; brandId; marketId?; language; slug; kind ContentKind; pageId; revision
  // unique on (brand, coalesce(market, nil), language, kind group, slug)
  // unique on (page, language)
}
model BlogCategory            { id; brandId; sortOrder; status ContentStatus; createdAt; updatedAt }
model BlogCategoryTranslation { brandId; blogCategoryId; language; name; slug; @@unique([brandId, language, slug]) }
```

Constraints:

- At most one `HOMEPAGE` per brand and market, and one for "all markets" (partial unique indexes). A homepage has no slug route.
- `published_revision` must reference an existing revision of the same page when the status is `PUBLISHED` or `SCHEDULED`.
- Drafts keep their slug free to change; the uniqueness that matters to visitors is on `content_route`.
- A trigger enforces the content state machine. Pages are archived, never deleted.

## 4. Banners and menus

```prisma
model Banner {
  id; brandId; marketId?; placement BannerPlacement
  status ContentStatus @default(DRAFT)
  priority Int @default(0); startsAt?; endsAt?      // end after start (check)
  mediaAssetId; mobileMediaAssetId?
  link Json?                                         // contentLinkSchema
  createdByStaffId; createdAt; updatedAt
}
model BannerTranslation { brandId; bannerId; language; heading?; subheading?; linkLabel? }
model Menu {                        // @@unique brand + market (or all) + location
  id; brandId; marketId?; location MenuLocation
  draftItems Json @default("[]")    // labels per language, link, up to 3 levels
  publishedItems Json?; publishedAt?; publishedByStaffId?
  createdAt; updatedAt
}
```

## 5. SEO and redirects

```prisma
model SeoSetting {                  // per brand, market (or all) and language
  id; brandId; marketId?; language
  titleTemplates Json               // per entity type, with listed variables only
  defaultDescription?; organization Json?; robotsRules Json @default("[]")
  updatedByStaffId; updatedAt
}
model SeoOverride {                 // what catalog translations do not hold
  id; brandId; entity SeoEntity; entityId; language
  canonicalPath?; noIndex Boolean; noFollow Boolean; imageMediaId?
  @@unique([brandId, entity, entityId, language])
}
model Redirect {
  id; brandId; fromPath; toTarget; status Int       // 301 or 302 (check)
  source RedirectSource; active Boolean @default(true)
  hits Int @default(0); lastHitAt?; createdByStaffId?; createdAt; updatedAt
  @@unique([brandId, fromPath])
}
model NotFoundHit {                 // paths only: no query string, no visitor data
  id; brandId; path; referrerHost?; hits; firstSeenAt; lastSeenAt; resolvedRedirectId?
  @@unique([brandId, path])
}
```

- `from_path` starts with one slash, has no query or anchor, and differs from the target (checks).
- A trigger follows the chain of active redirects from the new target and refuses a loop or a chain longer than 5.
- `not_found_hit` keeps at most 10 000 paths per brand; a job drops the least seen older than 90 days.

## 6. Product feed

```prisma
model FeedConfig {                  // @@unique([brandId, marketId, language, channel])
  id; brandId; marketId; language; channel FeedChannel; enabled Boolean
  options Json; updatedByStaffId; updatedAt
}
model FeedRun {
  id; brandId; feedConfigId; status FeedRunStatus; itemCount Int; skippedCount Int
  problems Json                     // product id and missing field, capped
  storageKey?; startedAt; finishedAt?
}
```

Sitemaps and robots are built on request and cached by brand, market and language; they need no table.

## 7. Consent and tracking

```prisma
model TrackingConfig {              // versioned like payment configuration
  id; brandId; marketId?; version Int; enabled Boolean
  publicIds Json                    // GA4, GTM, Meta Pixel
  secretsCiphertext String?         // Meta CAPI token, GA4 API secret; encrypted with the key ring
  createdByStaffId; createdAt
}
model ConsentRecord {               // append-only
  id; brandId; visitorId String     // random, made by the server; no IP, no user agent
  customerId?; analytics Boolean; marketing Boolean; policyVersion; createdAt
}
model OrderConsent { brandId; orderId @id; consentRecordId; createdAt }   // append-only
model ServerEvent {                 // outbox for purchase events (D7-09)
  id; brandId; orderId; target ServerEventTarget; event String
  status ServerEventStatus @default(PENDING); attempts; nextAttemptAt; lastError?; sentAt?
  @@unique([brandId, orderId, target, event])
}
```

- A new configuration is a new row; only `enabled` may change on an old one.
- Secrets are encrypted with the existing configuration encryption and are never returned by any API.
- `order_consent` is a separate table so the frozen order is not touched. A server event is created only when the linked consent allows the target (`GA4` needs analytics, `META_CAPI` needs marketing); the check is repeated at send time against the visitor's latest choice.
- Consent records are kept 13 months. A retention job removes older ones through a dedicated database function, the only delete path; a record linked to an order is kept as long as the order.

## 8. Campaigns

```prisma
model Campaign {
  id; brandId; marketId?; kind CampaignKind; channel String @default("EMAIL")
  status CampaignStatus @default(DRAFT)
  name; language; subject; body
  audience Json                     // filters from a fixed list
  delayHours Int?                   // abandoned cart only, 1 to 168 (check)
  scheduledAt?; createdByStaffId; sentByStaffId?; startedAt?; finishedAt?
  createdAt; updatedAt
}
model CampaignSend {
  id; brandId; campaignId; customerId; cartId?
  recipient?                        // cleared by retention after 30 days
  status CampaignSendStatus @default(PENDING); skipReason?; error?; sentAt?; createdAt
}
model MarketingSuppression {        // append-only: unsubscribes, bounces, complaints
  id; brandId; emailHash; reason; campaignId?; createdAt
  @@unique([brandId, emailHash])
}
```

- Every recipient is a customer of the brand with recorded marketing consent. **Guests receive no marketing**, including abandoned-cart reminders, because there is no consent record for them.
- Unique keys: one send per campaign and customer for broadcasts; one reminder per cart.
- Subject, body, language and audience are frozen once the campaign leaves `DRAFT` or `SCHEDULED` (trigger). A trigger enforces the campaign state machine. Sending needs `sent_by_staff_id`.
- At most one active abandoned-cart campaign per brand, market and language.
- Unsubscribe links carry a signed token, so no token table is needed. Unsubscribing adds a suppression row and withdraws the customer's marketing consent.
- Campaign mail has its own send table and does not use the transactional `notification_job`.

## 9. Changes to existing tables

None are altered apart from new relations to `media_asset`, `customer`, `cart` and `customer_order`. Catalog slug and SEO columns stay where they are; step 7.7 adds redirects when a catalog slug is retired, using `catalog_slug_history`.

## 10. Permissions checked by the API

| Tables | Read | Write |
|---|---|---|
| Content, banners, menus, blog | `cms.view` | `cms.edit` (drafts), `cms.publish` (publish, schedule, archive) |
| SEO, redirects, 404s, feeds | `seo.view` | `seo.edit`, `seo.publish` (robots rules and feed switch-on) |
| Tracking | `tracking.view` | `tracking.manage` |
| Campaigns | `marketing.view` | `marketing.edit`, `marketing.send` |

Consent, 404 and unsubscribe writes from visitors go through rate-limited public routes that take the brand from the trusted domain.

## 11. Differences from the approved plan, for your approval

| # | Plan said | Draft proposes | Why |
|---|---|---|---|
| 1 | `blog_post` tables | A blog post is a `content_page` of kind `BLOG_POST` | One draft, publish, revision and SEO path instead of two. The shared contract gains this kind |
| 2 | `page_section` table | Sections are one JSON list on the page | They are edited, published and restored as a whole |
| 3 | `menu_item` table | Menu items are JSON with a draft and a published copy | Same reason |
| 4 | `seo_meta` table | Page SEO lives on the page translation; `seo_override` holds canonical and index flags | Matches how catalog SEO is already stored |
| 5 | `audience_rule` table | Audience filters are JSON on the campaign | Frozen with the campaign when it is sent |
| 6 | Not listed | `content_route`, `order_consent`, `marketing_suppression` | Live addresses, consent at purchase time, and unsubscribes that survive account changes |

## 12. Open questions (recommendation first)

1. **Guests and abandoned carts:** no reminders to guests (recommended), or add a marketing checkbox at checkout in Phase 8 and remind guests who tick it.
2. **Market homepages:** one homepage for all markets with an optional per-market one (recommended), or one per market required.
3. **Retention:** 13 months for consent records, 30 days for campaign recipient addresses, 90 days for rare 404 paths (recommended).
4. **Blog:** one level of categories, no tags and no comments (recommended).

## 13. After approval

Migration `content_seo_marketing`, `schema.prisma`, the `BLOG_POST` content kind in the shared contract, and database tests for isolation, immutability, state machines, redirect loops and consent gating.

## 14. As implemented (step 7.2)

- The homepage limit ignores archived pages, so a homepage can be replaced.
- A page translation's slug is optional, for the homepage; live addresses in `content_route` always have one.
- Only one tracking configuration version per brand and market can be switched on.
- Rows are also never deleted (privilege revoked) in `blog_category`, `banner`, `redirect` (switched off instead), `tracking_config`, `server_event`, `campaign` and `campaign_send`.
- The database also refuses to move a server event to `SENDING` after the visitor has withdrawn, and to queue or send campaign mail to a customer without marketing consent.
- Suppression reasons are an enum (`UNSUBSCRIBE`, `BOUNCE`, `COMPLAINT`).
- Left to their services: the 10 000 path limit and clean-up of `not_found_hit` (step 7.7) and the suppression list check before sending (step 7.10).
