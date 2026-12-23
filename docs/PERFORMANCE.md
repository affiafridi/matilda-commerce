# Performance and Scalability

Performance is designed in from the start, without unnecessary infrastructure complexity.

## Targets [Approved — to be measured, not guaranteed]

| Metric | Target |
|---|---|
| LCP | ≤ 2.5 s |
| INP | ≤ 200 ms |
| CLS | ≤ 0.1 |

Measured with field data (RUM / Search Console CrUX) and lab tests (Lighthouse CI, Playwright traces) on mid-range mobile over UAE networks — [TESTING](TESTING.md).

## Strategies [Approved]

Next.js server rendering; static generation where suitable; incremental regeneration; store-aware caching; Redis caching with explicit invalidation; TanStack Query client caching; optimized DB indexes and efficient queries (no SELECT *, no N+1); pagination; lazy loading; responsive images in WebP/AVIF; CDN delivery (Cloudflare); code splitting; bundle-size budgets; background processing (BullMQ); connection pooling; readiness for high-traffic campaigns and seasonal spikes (Valentine's Day, Mother's Day, Eid, Ramadan, etc.).

## Caching rules [Approved]

- Cache keys always include **brand, market, language** (and currency/other pricing context where relevant).
- **Never cache private customer information across sessions** (no shared caching of personalized/authenticated responses).
- Cart, checkout, pricing quotes, inventory availability and payment operations use authoritative, fresh data — not stale caches.
- Catalog/CMS content may be cached with tag-based invalidation on publish/price change; availability shown on listings may be approximate but is re-validated at cart/checkout.

## Database [Proposed]

Index plan reviewed with schema design; query budgets per endpoint; slow-query logging; pooled connections (PgBouncer or Prisma pooling); read replicas only if measured need.

## Scalability path [Proposed]

Shared infrastructure first → scale API/storefront containers horizontally → isolate workers → separate storefronts per brand → regional databases if needed. Load tests for campaign peaks before launch ([TESTING](TESTING.md), [DEPLOYMENT](DEPLOYMENT.md)).

## Open

Peak traffic assumptions (orders/hour on peak days) — needed from the business to size infrastructure.

## Pictures

Staff upload a photo once; the shop never shows the upload itself.

- **In the admin, before sending:** photos longer than 3,200 pixels or heavier than 2.5 MB are made smaller in the browser (JPEG at 90%, PNG and WebP as WebP at 92%), so uploads are quick and very large phone photos still go in. 3,200 pixels is twice the largest size shown, so customers see no difference. A progress bar shows the upload, then "Optimising for the shop" while the server works.
- **On the server:** location and other hidden data are removed, and three sizes are made, each in WebP (quality 82) and AVIF (quality 55, effort 3).
- **In the shop:** every catalogue picture is offered as AVIF first, with WebP for browsers without AVIF (`<picture>`).

Measured on the 191 Flower development pictures (2026-12-23), average per picture:

| Size | Used for | WebP | AVIF |
|---|---|---|---|
| Thumbnail, 320 px | Cart, search, small cards | 10 KB | 7 KB |
| Medium, 800 px | Product cards, phones | 44 KB | 28 KB |
| Large, 1,600 px | Product page, zoom | 113 KB | 79 KB |

The uploads averaged 410 KB. At 100% zoom AVIF 55 and WebP 82 looked the same on a bouquet photo. Making the sizes takes about 1.5 seconds per photo on the development PC. Pictures stored before AVIF get their copies from `pnpm --filter @matilda/api media:avif` (safe to run again; 191 pictures took 202 seconds).

## Reports speed check (Phase 9 step 9.12)

Reports read finished days from the daily sales summary and only today live (D9-08). An opt-in test, `REPORTS_SPEED=1 pnpm --filter @matilda/api test:int -- reports-speed`, puts 50,000 confirmed orders over 90 days in two branches and expects each 90-day report to answer within 3 seconds (`REPORTS_SPEED_ORDERS` and `REPORTS_SPEED_LIMIT_MS` change both). It prints the time of each report.

Result on 2026-12-21 (development PC, busy with other programs, throwaway in-memory PostgreSQL):

| Measured | Time |
|---|---|
| Sales summary | 376 ms |
| Outstanding | 32 ms |
| Orders | 1,039 ms |
| Products | 1,139 ms |
| Customers | 1,124 ms |
| Order value | 295 ms |
| Rebuilding the summary for all 90 days | 1,702 ms (49 s before the fixes below) |

Two causes of slowness were found and fixed:

- The "first order of this guest" lookup compared `lower(contact_email)`. `lower()` is not leakproof, so under row-level security PostgreSQL does not use an index on it. Emails are saved in lower case, so the plain column is compared, with its own index (migration `20261221100000_first_order_index`). Keep this in mind for any index on an expression in a brand-scoped table.
- The rebuild joined the wanted days to the orders, and the planner read every order again for each day. Orders are now picked by a list of days.
