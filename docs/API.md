# API

NestJS REST API, versioned, documented with Swagger/OpenAPI. Only the API accesses the database.

## Order origin and filters (2026-12-07)

`POST` checkout order accepts optional `attribution` { referrer, landingPath, utmSource, utmMedium, utmCampaign, adClick, first: { …, at } }, sent only with analytics consent. The admin order list takes comma-separated values for `status`, `paymentStatus`, `fulfillmentStatus`, `branchId`, `source` and `origin` (`NONE` = not recorded). The overview returns `origins`.

## Surfaces [Approved]

```text
/api/v1/storefront/     public catalog, cart, checkout, content (brand-resolved by domain)
/api/v1/cart            guest and customer cart (Phase 5 step 5.4): GET, POST lines, PATCH/DELETE lines/:id, PATCH contact, PUT/DELETE coupon
/api/v1/checkout/orders/:orderId/payment/cod   cash on delivery (Phase 5 step 5.9)
/api/v1/checkout/orders/:orderId/payment/online   start a card payment attempt (Phase 5 step 5.11)
/api/v1/admin/brands/:brandId/orders              staff order list (filters: status, payment, fulfillment, market, branch, source, delivery dates, search) and detail; limited to the grant's market or branch (Phase 5 step 5.12, Phase 6 step 6.3)
/api/v1/admin/brands/:brandId/orders/manual                  POST staff-created order (phone, WhatsApp, walk-in), priced, checked and held like a website order; optional overrides (6.4)
/api/v1/admin/brands/:brandId/orders/:orderId/timeline        status changes and staff actions, oldest first (6.3)
/api/v1/admin/brands/:brandId/orders/:orderId/notes           POST internal note (6.3)
/api/v1/admin/brands/:brandId/orders/:orderId/cancel          POST with a reason: releases holds, returns stock (before production), gives back coupon use (6.5)
/api/v1/admin/brands/:brandId/production/board               GET open tasks by due time, filters branchId, date, status, assigneeStaffId (6.6)
/api/v1/admin/brands/:brandId/production/tasks/:taskId       GET one task as the baker sees it: item, options, instructions, slot; no prices, payment or contact (6.6)
/api/v1/admin/brands/:brandId/production/tasks/:taskId/status POST preparation, quality check, ready or rework (reason needed); the first start moves the order to in progress (6.6)
/api/v1/admin/brands/:brandId/production/tasks/:taskId/assign POST give to a person who can work at the branch, or null to return to the queue (6.6)
/api/v1/admin/brands/:brandId/production/orders/:orderId/plan POST create the missing tasks of a confirmed order (6.6)
/api/v1/admin/brands/:brandId/delivery/board                 GET assignments within scope, filters branchId, date, status, riderStaffId (6.7)
/api/v1/admin/brands/:brandId/delivery/mine                  GET the signed-in rider's open trips with recipient, address and cash to collect (6.7)
/api/v1/admin/brands/:brandId/orders/:orderId/delivery-return POST a failed delivery that will not be retried: goods back at the branch (6.7)
/api/v1/admin/brands/:brandId/orders/:orderId/pickup         POST pickup orders: PICKUP_READY, then PICKED_UP (6.7)
/api/v1/admin/brands/:brandId/refunds                        GET refunds within scope, filters status, orderId (6.8)
/api/v1/admin/brands/:brandId/refunds/:refundId              GET one refund with its decisions (6.8)
/api/v1/admin/brands/:brandId/orders/:orderId/refunds        POST ask for money back (refunds.create); the same idempotency key asks once (6.8)
/api/v1/admin/brands/:brandId/refunds/:refundId/approve      POST approve (refunds.approve); never your own request; a second person above the threshold (6.8)
/api/v1/admin/brands/:brandId/refunds/:refundId/reject       POST reject with a reason (6.8)
/api/v1/admin/brands/:brandId/refunds/:refundId/process      POST return the money: through the provider, or recorded with a reference for cash on delivery and manual refunds (6.8)
/api/v1/admin/brands/:brandId/notifications/log              GET what was sent, recipient masked; filters orderId, event, status, channel (6.10)
/api/v1/admin/brands/:brandId/notifications/templates        GET all template versions and the built-in wording; POST a new version, which replaces the live one (6.10)
/api/v1/admin/brands/:brandId/notifications/templates/preview POST a template shown with sample values, nothing saved or sent (6.10)
/api/v1/admin/brands/:brandId/customers                      GET customers with order counts, filters q, status, page, limit (customers.view, whole brand) (6.11)
/api/v1/admin/brands/:brandId/customers/:customerId          GET profile with preferences, notes and the orders the actor may see; PATCH name, phone, language (customers.edit) (6.11)
/api/v1/admin/brands/:brandId/customers/:customerId/notes    POST an internal note (customers.notes) (6.11)
/api/v1/customer/addresses                                   GET, POST; PATCH, DELETE /:id: saved delivery addresses of the signed-in customer (max 10, one default, CSRF on writes)
/api/v1/customer/orders                                      GET the signed-in customer's own orders (6.11)
/api/v1/customer/orders/:orderId                             GET one of their own orders, customer-safe view (6.11)
/api/v1/orders/lookup                                        POST guest lookup by order number and email; 5 per minute; one 404 for every miss (6.11)
/api/v1/customer/notifications                               GET in-app messages; POST :messageId/read (6.11)
/api/v1/customer/notification-preferences                    GET and PUT the email and in-app switches (6.11)
/api/v1/admin/brands/:brandId/documents                      GET issued documents, filters orderId, kind (documents.view, per-order scope) (6.9)
/api/v1/admin/brands/:brandId/documents/:documentId          GET the frozen content; /print returns the printable HTML page (6.9)
/api/v1/admin/brands/:brandId/orders/:orderId/documents      POST issue INVOICE, or RECEIPT (paymentAttemptId) or CREDIT_NOTE (refundId); asking again returns the same document (documents.issue) (6.9)
/api/v1/customer/orders/:orderId/documents                   GET documents of their own order; /:documentId/print the printable page (6.9)
/api/v1/admin/brands/:brandId/orders/:orderId/reprice         POST new lines and optional day and slot for an order waiting for payment; prices again, moves the hold, records a revision (orders.edit) (6.5)
/api/v1/admin/brands/:brandId/orders/:orderId/amend           POST correct contact, recipient, address text, notes before production starts; a new revision (6.5)
/api/v1/admin/brands/:brandId/orders/:orderId/hold | resume   POST with a reason (6.3)
/api/v1/admin/brands/:brandId/orders/:orderId/branch          POST, only for an order with no branch yet (6.3)
/api/v1/admin/brands/:brandId/orders/:orderId/delivery        POST assign or change rider; PATCH .../delivery/:assignmentId out for delivery, delivered, failed, cancelled (6.3)
/api/v1/admin/brands/:brandId/payment-configs   GET, POST, PATCH :id (masked, versioned; Phase 5 step 5.9)
/api/v1/admin/brands/:brandId/orders/:orderId/payments   GET, POST manual (Phase 5 step 5.9)
/api/v1/checkout        POST start (validate delivery, quote, hold stock and slot), POST orders (place the order, idempotent), POST extend, DELETE (Phase 5 steps 5.7 and 5.8)
/api/v1/admin/brands/:brandId/promotions   promotions and coupons (Phase 5 step 5.5)
/api/v1/admin/          staff operations (brand/market/branch scoped)
/api/v1/customer/       authenticated customer account
/api/v1/production/     production staff views
/api/v1/delivery/       delivery manager / rider operations
/api/v1/webhooks/       inbound provider callbacks (signature-verified)
/api/v1/integrations/   external/system integrations (API-key or OAuth, scoped)
```

Each surface has its own guards, DTOs and rate limits. Staff and customer authentication never share a realm.

## Standards [Approved]

- REST conventions, proper HTTP status codes, consistent error envelope (code, message, field errors, request id).
- Request validation (Zod/DTO); response validation where appropriate; never expose internal DB models or unnecessary sensitive data.
- Pagination, filtering, sorting, searching on list endpoints (cursor or offset — **[Open]**).
- Authentication + granular permission guards + brand/market/branch scope on every protected route.
- Rate limiting (Redis), brute-force protection on auth.
- **Idempotency keys** for checkout, payment initiation, refunds, order creation.
- Database transactions for multi-step writes; efficient queries — no `SELECT *`, no N+1.
- Structured logging (Pino) with request ids, no secrets/PII.
- Webhook signature verification, replay protection, idempotent handling.
- Swagger/OpenAPI generated per surface; kept current.
- Business logic in services, not controllers.

## Implemented in Phase 1

- Base path `/api/v1`; `GET /api/v1/health` (liveness) and `GET /api/v1/health/ready` (readiness; 503 when the database is unreachable). Both are public and exempt from request logging.
- Swagger UI `/api/docs` and JSON `/api/docs-json` (enabled by default outside production; `SWAGGER_ENABLED` overrides).
- Standard error body (`ApiErrorBody` in `@matilda/types`): `statusCode`, `code`, `message`, optional `errors[{path,message}]`, `requestId`, `timestamp`, `path`. Unknown errors return `INTERNAL_ERROR` with no internals; details go to logs only.
- `X-Request-Id` is accepted (8–64 chars `[\w-]`) or generated, echoed on every response, and attached to logs.
- Input validation uses `ZodValidationPipe` with schemas from `@matilda/validation` (`VALIDATION_FAILED` with per-field errors).
- Helmet security headers; CORS restricted to `CORS_ORIGINS`.
- Not implemented yet: surface prefixes (`/storefront`, `/admin`, ...), authentication, authorization guards, tenant resolution, rate limiting, idempotency, pagination helpers beyond the shared query schema.

## Admin management API (Phase 2 step 2.7)

`POST /api/v1/admin/auth/csrf` issues a fresh per-session CSRF token for the current session cookie (needed after a page reload; Origin-checked, response unreadable cross-site); the old token stops working.

All under `/api/v1/admin`, cookie-authenticated, tagged `admin-*` in Swagger. Reads need the `*.view` permission, writes the `*.manage` one (sensitive ones also need a fresh step-up). Out-of-scope records answer 404 and lists are filtered to scope. List responses for staff are paginated (`page`, `pageSize`); the audit log uses keyset paging (`before`, `limit`, response `nextBefore`).

| Area | Routes |
|---|---|
| Context | `GET /me`, `GET /me/context` (optional `X-Admin-Brand`) |
| Brands | `GET/POST /brands`, `GET/PATCH /brands/:id`, `GET/POST /brands/:id/domains`, `PATCH/DELETE /brands/:id/domains/:domainId` |
| Markets | `GET/POST /markets`, `GET/PATCH /markets/:id` (`orderTrackingEnabled`, default true, needs `markets.manage`; when false the guest order lookup answers 404 and the storefront context reports it) |
| Branches | `GET/POST /branches`, `GET/PATCH /branches/:id`, `PUT/DELETE /branches/:id/markets/:marketId` |
| Staff | `GET/POST /staff`, `GET/PATCH /staff/:id`, `POST /staff/:id/invite`, `PATCH /staff/:id/status`, `POST /staff/:id/assignments`, `DELETE /assignments/:id` |
| Access | `GET /permissions`, `GET/POST /roles`, `GET/PATCH/DELETE /roles/:id`, `POST /roles/:id/clone` |
| Audit | `GET /audit` |

## Catalog admin API (Phase 3 step 3.3)

All under `/api/v1/admin/brands/:brandId/catalog`, cookie-authenticated like the rest of the admin API. The brand is part of the path and is authorized by the server: reads need `products.view` and writes `taxonomy.manage` over that brand (a market- or branch-scoped grant cannot edit brand-wide catalog data); a record of another brand answers 404. Lists are paginated (`page`, `pageSize`) and support `search`; taxonomy lists also take `status`. Validation errors answer 400, business-rule errors 422, conflicts 409.

| Area | Routes |
|---|---|
| Taxonomy (`:kind` = `categories`, `collections` or `tags`) | `GET/POST /:kind`, `GET/PATCH/DELETE /:kind/:id`, `PUT/DELETE /:kind/:id/translations/:language` |
| Attributes | `GET/POST /attributes`, `GET/PATCH/DELETE /attributes/:id`, `PUT/DELETE /attributes/:id/translations/:language` |
| Attribute values | `POST /attributes/:id/values`, `PATCH/DELETE /attributes/:id/values/:valueId`, `PUT/DELETE /attributes/:id/values/:valueId/translations/:language` |

- Create takes `translations` (English required, one per language); a missing `slug` is built from the name (`SLUG_REQUIRED` when the name has no letters or digits). Same slug in the same language answers `SLUG_TAKEN` (409).
- Categories accept `parentId`; `CATEGORY_TREE_INVALID` (422) for a cycle or more than 4 levels, `PARENT_NOT_FOUND`, `CATEGORY_HAS_CHILDREN` and `CATEGORY_IN_USE` (409) on delete.
- Attributes: `KEY_TAKEN` (409), `ATTRIBUTE_IN_USE` and `ATTRIBUTE_VALUE_IN_USE` (409) when products use them, `COLOUR_NOT_ALLOWED` (422) for colours on non-colour attributes. Deleting the English translation answers `ENGLISH_REQUIRED` (422).
- Deletes are soft. Changed or deleted slugs of categories and collections are kept as redirect history; tags have no public URL and keep none.
- Audit actions: `category|collection|tag.create|update|delete|translation.set|translation.delete`, `attribute.create|update|delete|translation.*|value.*`.

### Products (Phase 3 step 3.4)

Under the same base path, `/products`. Same authorization model; each action needs its own permission over the brand: `products.view` (list, get), `products.create`, `products.edit` (details, translations, taxonomy, availability), `products.delete`, `products.publish` (publish, unpublish, archive and setting `publishAt` or `unpublishAt`).

| Action | Route |
|---|---|
| List, create | `GET/POST /products` (list filters: `search`, `status`, `type`, `categoryId`, `page`, `pageSize`) |
| Read, edit, delete | `GET/PATCH/DELETE /products/:id` |
| Translations | `PUT/DELETE /products/:id/translations/:language` |
| Categories, collections, tags, primary category | `PUT /products/:id/taxonomy` (replaces all) |
| Markets and branches | `PUT /products/:id/availability` (replaces all) |
| Status | `POST /products/:id/publish`, `/unpublish`, `/archive` |

- A product is created as a draft whatever status is sent. Responses include `visibility` (`draft`, `scheduled`, `live`, `expired`, `archived`), derived from status and the publish window, and the ids of its categories, collections, tags, markets and branches.
- Errors: `SKU_TAKEN`, `SLUG_TAKEN` (409); `SKU_NOT_ALLOWED`, `QUANTITY_INVALID`, `SCHEDULE_INVALID`, `NOT_PUBLISHABLE`, `TYPE_LOCKED`, `MARKET_NOT_FOUND`, `BRANCH_NOT_AVAILABLE`, `CATEGORY_NOT_FOUND`, `COLLECTION_NOT_FOUND`, `TAG_NOT_FOUND`, `ENGLISH_REQUIRED` (422); `PRODUCT_IN_USE` (409, bundle component or add-on).
- Attributes and variations (step 3.5), all under `/products/:id` with `products.view` to read and `products.edit` to change:

| Action | Route |
|---|---|
| Attributes of a product | `GET/PUT /attributes` (replaces all: `attributeId`, `drivesVariations`, `visible`, `sortOrder`, `valueIds`) |
| Variations | `GET /variations`, `POST /variations/generate` (`skuPrefix`), `POST /variations` (`sku`, `values` as attributeId to valueId), `PATCH /variations` (bulk `items`), `PATCH/DELETE /variations/:variationId` |

  Errors: `NOT_VARIABLE`, `NO_VARIATION_ATTRIBUTES`, `TOO_MANY_VARIATIONS`, `COMBINATION_INVALID`, `SKU_INVALID`, `ATTRIBUTE_NOT_FOUND`, `VALUE_NOT_FOUND`, `DUPLICATE_ATTRIBUTE` (422); `SKU_TAKEN`, `COMBINATION_EXISTS`, `ATTRIBUTE_IN_USE_BY_VARIATIONS`, `VALUE_IN_USE_BY_VARIATIONS`, `VARIATION_IN_USE` (409). A variation's price, image and stock come in steps 3.6, 3.9 and Phase 4.
- Prices (step 3.6), under `/products/:id`: `GET /prices` (`products.view`), `PUT /prices` (`pricing.edit`; replaces all; body `prices: [{marketId, currency, regular, sale?, saleStartsAt?, saleEndsAt?, variationId?}]`, amounts in minor units such as fils), `DELETE /prices/:priceId` (`pricing.edit`), `GET /price-preview?marketId=&at=` (`products.view`; returns per item `regular`, `sale`, `effective`, `onSale` and a plain decimal `display`). `variationId` is required for variable products and not allowed for others. Errors: `VARIATION_REQUIRED`, `VARIATION_NOT_ALLOWED`, `VARIATION_NOT_FOUND`, `DUPLICATE_PRICE`, `MARKET_NOT_FOUND`, `CURRENCY_NOT_IN_MARKET` (422), amounts that are not whole non-negative numbers or a sale not below the regular price (400). Display formatting with symbols and locale belongs to the storefront.
- Customization options (step 3.7): `GET /products/:id/options` (`products.view`) and `PUT /products/:id/options` (`products.edit`; also `pricing.edit` when any option price changes). Body `groups: [{key, type, required, minSelect, maxSelect, maxLength, sortOrder, translations:[{language,label,helpText}], choices:[{key, sortOrder, translations, prices}], prices:[{marketId,currency,delta}], showWhen:[{groupKey, operator: FILLED|EQUALS|NOT_EQUALS, choiceKey}]}]`. The whole list replaces the current one; options and choices are matched by `key`. Errors (422): `ENGLISH_REQUIRED`, `DUPLICATE_OPTION_KEY`, `DUPLICATE_CHOICE_KEY`, `CHOICES_REQUIRED`, `CHOICES_NOT_ALLOWED`, `MAX_LENGTH_NOT_ALLOWED`, `SELECTION_LIMITS_INVALID`, `PRICE_TARGET_INVALID`, `DUPLICATE_PRICE`, `RULE_TARGET_NOT_FOUND`, `RULE_INVALID`, `RULE_CYCLE`, `MARKET_NOT_FOUND`, `CURRENCY_NOT_IN_MARKET`. Options never change a SKU or stock; the storefront and checkout apply the visibility rules and charges in later phases.
- Add-ons (step 3.8): `GET /products/:id/addons` (`products.view`), `PUT /products/:id/addons` (`products.edit`; also `pricing.edit` when an add-on price changes). Body `groups: [{key, required, minSelect, maxSelect, sortOrder, translations, items:[{kind: INLINE|PRODUCT, key?, productId?, variationId?, maxQuantity, sortOrder, translations, prices:[{marketId,currency,delta}]}]}]`. Inline items have a key, an English label and prices; product items name a simple product, or a variation of a variable product, and take that product's own price (no `prices`). Errors (422): `DUPLICATE_ADDON_KEY`, `DUPLICATE_ADDON_ITEM`, `ADDON_ITEM_INVALID`, `PRICE_NOT_ALLOWED`, `SELECTION_LIMITS_INVALID`, `ADDON_SELF`, `ADDON_PRODUCT_NOT_FOUND`, `ADDON_PRODUCT_INVALID`, `VARIATION_REQUIRED`, `VARIATION_NOT_FOUND`, `VARIATION_NOT_ALLOWED`, plus the price errors of options.
- Public catalog (step 3.10, no sign-in, brand and market from the request host): `GET /api/v1/catalog/categories` (tree), `/collections`, `/products?category&collection&tag&q&sort=featured|newest|price_asc|price_desc&page&limit` (limit at most 48, default 24; response `{language,total,page,limit,items}`) and `/products/:slug`. Common query: `language` (a language of the market; otherwise 400 `UNSUPPORTED_LANGUAGE`) and, only on brand-wide domains, `market` (market code). Errors: 404 `TENANT_NOT_FOUND` (unknown host), `MARKET_REQUIRED`, `MARKET_NOT_FOUND`, `PRODUCT_NOT_FOUND`, `CATEGORY_NOT_FOUND`, `COLLECTION_NOT_FOUND`, `TAG_NOT_FOUND`. Prices are `{currency, amount (minor units), regular, onSale, display, from?}`; `from` is true for a variable product's lowest price. Product detail adds `images`, `categories`, `tags`, `attributes`, `variations` (id, price, picture, chosen values), `options`, `addons`, `bundle` and `alternates` (slug in each language). A slug is the one lists show: that of the response language, or the English one of an item with no translation in it; this holds for `/products/:slug` and the `category`, `collection` and `tag` filters. Cache-Control is `public, max-age=30, stale-while-revalidate=60`, `Vary: Host, X-Forwarded-Host`.
- Product filters (added 2026-12-07): `/products` also takes `attr=<attribute key>:<value key>,<value key>` (repeatable; any value of one attribute, every attribute named; at most 8 attributes of 30 values), `minPrice` and `maxPrice` (minor units, on the price paid now). For a product sold in sizes, the attribute and price conditions must hold for one and the same active size, and the card shows the price of the matching sizes. Only brand-wide attributes that are visible, or drive variations, can be filtered on; an unknown one matches nothing. `GET /catalog/filters?category&collection&tag&q` returns `{language, price: {currency,min,max}|null, attributes: [{key,label,kind,values:[{key,label,colorHex,count}]}]}` for what is on sale in that scope; chosen attributes and prices do not change it. Colour is a `COLOR` attribute and stem count an attribute that drives variations, both set up in admin; no key is built into the code.
- Media (step 3.9, permission `media.manage` over the brand): `POST /media` (multipart form with `file` and optional `altText`, English) returns the asset with its variants (`THUMBNAIL` 320, `MEDIUM` 800, `LARGE` 1600 pixels wide); `GET /media?limit&offset&search&filter=all|noAlt|noProduct&sort=newest|oldest|name|largest` (returns `counts`, and `usedOn` products per item); the taxonomy and attribute lists include `productCount`; `GET /media/:id`; `PUT /media/:id/alt` (`translations: [{language, altText}]`, English required); `DELETE /media/:id` (204). `GET/PUT /products/:id/media` (`items: [{mediaAssetId, isPrimary?}]`, at most 30, order = display order) and `PUT /products/:id/variations/:variationId/media` (`mediaAssetId` or `null`). Errors: 400 `FILE_REQUIRED`; 413 `FILE_TOO_LARGE`; 409 `DUPLICATE_MEDIA`, `MEDIA_IN_USE`; 422 `UNSUPPORTED_IMAGE`, `ALT_REQUIRED`, `MEDIA_NOT_FOUND`, `MEDIA_NOT_READY`, `DUPLICATE_MEDIA_ITEM`, `PRIMARY_MEDIA_CONFLICT`, `ENGLISH_REQUIRED`.
- Public pictures (step 3.9): `GET /api/v1/media/:brandId/:assetId/:kind` with `kind` = `thumbnail`, `medium` or `large` (WebP), or the same with `.avif` (`medium.avif`, AVIF, about a third smaller). No sign-in; only the resized sizes are served (never the original), with `Cache-Control: public, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff` and `Cross-Origin-Resource-Policy: cross-origin`. A changed picture is a new asset, so the long cache is safe. A picture stored before AVIF existed answers its `.avif` address with the WebP file, cached for one hour only, until `media:avif` has made its copy.
- Bundles (step 3.8): `GET/PUT /products/:id/bundle` (`products.view` / `products.edit`; bundle products only). Body `items: [{productId, variationId?, quantity, sortOrder}]`. The bundle's price is its own fixed per-market price (`/prices`). Errors (422): `NOT_BUNDLE`, `COMPONENT_SELF`, `COMPONENT_NOT_FOUND`, `COMPONENT_INVALID`, `DUPLICATE_COMPONENT`, `VARIATION_REQUIRED`, `VARIATION_NOT_FOUND`, `VARIATION_NOT_ALLOWED`. Deleting a product or variation used as a component or add-on answers 409 (`PRODUCT_IN_USE`, `VARIATION_IN_USE`).
- A product with no market is sold nowhere. Variations (3.5), prices (3.6), options (3.7), add-ons and bundles (3.8) and media (3.9) attach to products later; step 3.5 and 3.6 will add their requirements to publishing.

## Delivery API (Phase 4 step 4.3)

- Locations (shared tree, no brand): `GET /admin/delivery/areas?countryIso2&parentId&level` (`delivery.view`), `GET /admin/delivery/areas/:id`; platform staff only (`delivery.manage` with no brand scope): `POST` (`countryIso2, parentId?, level EMIRATE|CITY|AREA, code, sortOrder, status, translations[{language,name}]`), `PATCH /:id` (`code, sortOrder, status`), `PUT/DELETE /:id/translations/:language`, `DELETE /:id` (204). Errors: 422 `ENGLISH_REQUIRED`, `DUPLICATE_LANGUAGE`, `UNKNOWN_COUNTRY`, `PARENT_NOT_FOUND`, `AREA_TREE_INVALID` (an emirate is the top, a city sits under an emirate, an area under an emirate or a city); 409 `AREA_CODE_TAKEN`, `AREA_IN_USE` (sub-locations, zone coverage or restrictions exist).
- Zones (over the brand in the path): `GET /admin/brands/:brandId/delivery/zones?marketId` and `/:id` (`delivery.view`); `POST` (`marketId, code, sortOrder, status, translations`), `PATCH /:id`, `PUT/DELETE /:id/translations/:language`, `PUT /:id/areas` (`areaIds`, replaces coverage), `PUT /:id/branches` (`branches:[{branchId, priority}]`, replaces serving branches), `DELETE /:id` (204) all need `delivery.manage`. A zone is `{id, marketId, code, sortOrder, status, translations, areaIds, branches}`. Errors: 404 `MARKET_NOT_FOUND`, `ZONE_NOT_FOUND`; 409 `ZONE_CODE_TAKEN`, `AREA_ALREADY_COVERED` (a location is in one zone per market), `ZONE_IN_USE` (charges, slots or restrictions exist); 422 `ENGLISH_REQUIRED`, `AREA_NOT_FOUND`, `AREA_COUNTRY_MISMATCH`, `BRANCH_NOT_FOUND` (also for a branch of another brand), `BRANCH_NOT_AVAILABLE` (branch not linked to the zone's market), `DUPLICATE_BRANCH`. Every write is audited (`delivery.area.*`, `delivery.zone.*`).

### Calendar, methods and charges (step 4.4)

All under `/admin/brands/:brandId/delivery`. Reads need `delivery.view`; the calendar writes need `branches.calendar`; methods and charges need `delivery.manage` (sensitive, step-up). The service checks the permission again over the record's own scope.

- Hours: `GET branches/:branchId/hours` returns `{branchId, timezone, days:[{weekday 0-6 (0 = Sunday), ranges:[{start,end}]}]}` for all seven days (closed days have no ranges). `PUT` replaces the week with `days` (HH:mm local time, up to four ranges per day, no overlaps, each weekday once). A branch the brand does not serve is 404. Hours belong to the brand, so a branch shared by two brands keeps separate hours for each.
- Closures: `GET closures?from&to&marketId&branchId` (dates `YYYY-MM-DD`), `POST closures {closedOn, marketId?, branchId?, reason?}` (not both market and branch; none means the whole brand), `DELETE closures/:id` (204). Brand and market closures need `delivery.manage`; a branch closure needs `branches.calendar` (or `delivery.manage`) over that branch.
- Methods: `GET methods?marketId`, `GET/PATCH/DELETE methods/:id`, `POST methods {marketId, kind SAME_DAY|NEXT_DAY|SCHEDULED, code, sortOrder, status, translations}`, `PUT/DELETE methods/:id/translations/:language`. Errors: 422 `ENGLISH_REQUIRED`; 409 `METHOD_CODE_TAKEN`, `METHOD_IN_USE` (it has charges); 404 `MARKET_NOT_FOUND`.
- Charges: `GET charges?zoneId&methodId`, `POST charges {zoneId, methodId, currencyCode, feeMinor, minimumOrderMinor = 0, freeOverMinor?}`, `PATCH charges/:id`, `DELETE charges/:id`. Amounts are whole minor units (no fractions or negatives); `freeOverMinor` cannot be below `minimumOrderMinor`. Errors: 422 `MARKET_MISMATCH`, `CURRENCY_NOT_IN_MARKET`, `THRESHOLD_BELOW_MINIMUM`; 409 `CHARGE_EXISTS`. Fees are applied by the backend at checkout (later phases), never taken from the client.
- Audit actions: `delivery.hours.put`, `delivery.closure.create|delete`, `delivery.method.*`, `delivery.charge.*`.

### Slots (step 4.5)

`/admin/brands/:brandId/delivery/slots`: `GET ?marketId&branchId&zoneId&weekday` and `GET /:id` (`delivery.view`); `POST`, `PATCH /:id`, `DELETE /:id` (204) need `delivery.manage`. A slot is `{id, marketId, branchId, zoneId|null, weekday 0-6, startTime, endTime, capacity, cutoffTime, cutoffDaysBefore 0-14, methods[SAME_DAY|NEXT_DAY|SCHEDULED], status}`; times are local `HH:mm` in the branch time zone, capacity is whole orders per date, and `zoneId` empty means every zone the branch serves. Errors: 422 `SLOT_RANGE_INVALID`, `SLOT_CUTOFF_INVALID` (same-day cutoff must be before the start), `DUPLICATE_METHOD_KIND`, `MARKET_MISMATCH`, `BRANCH_NOT_AVAILABLE`; 409 `SLOT_EXISTS`, `SLOT_IN_USE` (bookings on record; set it inactive); 404 `MARKET_NOT_FOUND`, `BRANCH_NOT_FOUND`, `ZONE_NOT_FOUND`, `SLOT_NOT_FOUND`. Audit: `delivery.slot.create|update|delete`.

### Restrictions (step 4.6)

`/admin/brands/:brandId/delivery/restrictions`: `GET ?marketId&target&targetId&condition&status` and `GET /:id` (`delivery.view`); `POST`, `PATCH /:id` (only `note` and `status`), `DELETE /:id` (204) need `delivery.manage` (sensitive, step-up). A restriction means the target cannot be delivered when the condition matches. Body: `{marketId, target PRODUCT|CATEGORY|COLLECTION, targetId, condition, note?, status}` plus the field of the condition: `AREA` with `areaId`, `ZONE` with `zoneId`, `DATE_RANGE` with `dateFrom` and `dateTo` (`YYYY-MM-DD`, end not before start), `WEEKDAY` with `weekday` 0-6, `METHOD` with `methodKind`. To change what a rule does, delete it and add another. Errors: 404 `MARKET_NOT_FOUND`, `PRODUCT_NOT_FOUND`, `CATEGORY_NOT_FOUND`, `COLLECTION_NOT_FOUND`, `ZONE_NOT_FOUND`, `AREA_NOT_FOUND`, `RESTRICTION_NOT_FOUND`; 422 `MARKET_MISMATCH`, `AREA_COUNTRY_MISMATCH`. Deleting a zone or location that restrictions use answers 409 (`ZONE_IN_USE`, `AREA_IN_USE`). Audit: `delivery.restriction.create|update|delete`.

### Inventory: stock levels and ledger (step 4.7)

All under `/admin/brands/:brandId/inventory`. The route permission gates entry; the service checks `inventory.view` / `inventory.adjust` over the brand and over the branch of each stock row.

- `GET settings` (`inventory.view`), `PUT settings` (`inventory.adjust` over the whole brand): `{reservationMinutes 1-240, maxExtensions 0-5, defaultOutOfStock HIDE|SHOW_UNAVAILABLE|ALLOW_BACKORDER}`. Moving the default to `ALLOW_BACKORDER` also sets it on rows that follow the default (`rowsSetToBackorder` in the answer).
- `GET stock?branchId&productId&variationId&low&page&pageSize` returns `{items, page, pageSize, total}`; a row is `{id, branchId, productId, variationId, onHand, reserved, available, lowStockThreshold, low, outOfStock, effectiveOutOfStock}`. `POST stock {branchId, productId, variationId?, lowStockThreshold?, outOfStock?}` starts tracking at zero; `GET/PATCH stock/:id` (`lowStockThreshold`, `outOfStock`; 409 `STOCK_RESERVED` when backorder cannot be switched off yet).
- `POST stock/:id/movements {type RECEIPT|ADJUSTMENT_IN|ADJUSTMENT_OUT|WASTAGE, quantity, reason, referenceType?, referenceId?}` (reason required except for receipts) and `POST stock/:id/count {counted, reason}` return `{movement, stock}`. `GET stock/:id/movements?limit&before` returns `{items, next}` newest first.
- Errors: 404 `STOCK_NOT_FOUND`, `PRODUCT_NOT_FOUND`, `BRANCH_NOT_FOUND`; 409 `STOCK_ROW_EXISTS`, `INSUFFICIENT_STOCK`, `STOCK_RESERVED`; 422 `STOCK_SHAPE_INVALID` (bundle, variable product without variation, simple product with variation), `BRANCH_NOT_AVAILABLE`, `QUANTITY_TOO_LARGE`, `NO_CHANGE`. Audit: `inventory.stock.create|update|<movement type>`, `inventory.settings.put`.

### Inventory: reservations (step 4.8)

Under `/admin/brands/:brandId/inventory/reservations`; both routes need brand-wide inventory permissions (a branch-scoped manager gets 403).

- `GET ?status=ACTIVE|COMMITTED|RELEASED|EXPIRED&limit` (`inventory.view`) returns `{stock: [{checkoutRef, status, expiresAt, lines: [{stockLevelId, quantity}]}], slots: [{checkoutRef, status, slotId, date, units, expiresAt}]}`.
- `POST :checkoutRef/release` (`inventory.adjust`) frees an open hold; 404 when nothing is open. Audit `inventory.reservation.release`.
- Service contract for the checkout (Phase 5, no HTTP route): `hold({brandId, marketId, checkoutRef, lines[], slot?{slotId, date, units}})`, `extend`, `confirm(brandId, checkoutRef, orderRef)`, `release`, `expireDue`. Errors: 404 `STOCK_NOT_FOUND`, `SLOT_NOT_FOUND`, `MARKET_NOT_FOUND`, `RESERVATION_NOT_FOUND`; 409 `INSUFFICIENT_STOCK`, `SLOT_FULL`, `RESERVATION_EXISTS`, `RESERVATION_EXPIRED`, `EXTENSION_LIMIT`; 422 `SLOT_DATE_MISMATCH`.

### Inventory: transfers (step 4.9)

Under `/admin/brands/:brandId/inventory/transfers`. Route entry needs `inventory.view` (reads) or `inventory.transfer` (writes); the service then checks the permission over the branch concerned.

- `GET ?status=REQUESTED|IN_TRANSIT|RECEIVED|CANCELLED&branchId&discrepancy=true` and `GET :id`. A transfer is `{id, fromBranchId, toBranchId, status, note, shippedAt, receivedAt, createdAt, hasDiscrepancy, lines: [{id, productId, variationId, quantityRequested, quantityShipped, quantityReceived, discrepancy, difference, discrepancyNote}]}`.
- `POST {fromBranchId, toBranchId, note?, lines: [{productId, variationId?, quantity}]}` requests a transfer (1 to 100 distinct items, branches differ).
- `POST :id/ship {lines?: [{lineId, quantity}]}` (default: all requested quantities), `POST :id/receive {lines?: [{lineId, quantity, note?}]}` (default: the shipped quantities), `POST :id/cancel {reason?}`.
- Errors: 409 `TRANSFER_STATE`, `INSUFFICIENT_STOCK`, `STOCK_RESERVED`; 404 `STOCK_NOT_FOUND`; 422 `SHIPPED_EXCEEDS_REQUESTED`, `NOTHING_TO_SHIP`, `DISCREPANCY_NOTE_REQUIRED`, `QUANTITY_TOO_LARGE`. Audit: `inventory.transfer.request|ship|receive|cancel`.

### Delivery: availability, assignment and the tester (steps 4.10 and 4.11)

Public reads (brand from the host, `Cache-Control: no-store`, no branch ids or quantities in the answers):

- `GET /delivery/areas` the areas the market delivers to, with names in the shopper's language.
- `POST /delivery/availability {areaId, lines: [{productId, variationId?, quantity}], from?, days?}` (1 to 50 lines, 1 to 31 days, default 14) returns `{deliverable, reason, zoneId, dates: [{date, slots: [{slotId, start, end, method: {id, kind}, currencyCode, feeMinor, minimumOrderMinor, freeOverMinor}]}]}`. `reason` is `AREA_NOT_COVERED`, `RESTRICTED`, `NO_BRANCH_CAN_SERVE`, `NO_SLOTS` or null. 404 `PRODUCT_NOT_FOUND`, `VARIATION_NOT_FOUND`, `AREA_NOT_FOUND`; 422 `QUANTITY_OUT_OF_RANGE`.
- `POST /delivery/stock-status {lines}` returns `AVAILABLE`, `LOW` or `UNAVAILABLE` per line.

Admin, under `/admin/brands/:brandId/delivery`:

- `GET assignment-rules?marketId` returns `{marketId, rules: [{id, kind, position, status, ranks}]}`; `PUT assignment-rules {marketId, rules: [{kind, status}]}` replaces the list (`delivery.manage`, audited as `delivery.assignment_rules.put`). Kinds: `COVERS_AREA`, `HAS_STOCK`, `OPEN_IN_TIME` (always on) and `PRIORITY`, `CLOSEST`, `LEAST_LOADED` (ranking).
- `POST availability-test {marketId, areaId, lines, from?, days?}` the same answer a shopper would get, plus the branches able to serve it (`delivery.view`).
- `POST assignment/preview {marketId, areaId, lines, date, slotId?, location?, branchId?}` returns `{chosenBranchId, reason, rules, ranking: [{branchId, priority, loadBooked, distanceMeters}], check?}`. 409 `NO_ELIGIBLE_BRANCH`, `SLOT_UNAVAILABLE`.
- `POST assignment/override {marketId, areaId, lines, date, slotId?, branchId, reason, reference?}` (`delivery.assign`) returns `{branchId, automaticBranchId, changed}`; 422 `BRANCH_NOT_ELIGIBLE`; audit `delivery.assignment.override`.

## Customer API (Phase 2 step 2.8)

Brand comes from the host only. Cookie `matilda_customer`; mutations need a same-brand `Origin` and, when signed in, the `X-CSRF-Token` returned by login.

| Route | Notes |
|---|---|
| `POST /customer/auth/register` | 202 always (enumeration-safe) |
| `POST /customer/auth/verify-email` | `{token}`, single-use, 24 h |
| `POST /customer/auth/login` | 200 + cookie + `csrfToken`; uniform 401; 429 after repeated failures |
| `POST /customer/auth/forgot-password` | 202 always |
| `POST /customer/auth/reset-password` | `{token, password}`, single-use, 1 h, revokes sessions |
| `GET/PATCH /customer/me` | profile and marketing consent |
| `POST /customer/auth/logout`, `/customer/me/verification-email`, `/customer/me/password`, `/customer/me/deletion-request` | signed in |
| `GET /admin/customers[/:id]` | staff, `customers.view`, brand-wide or platform scope |

## Content API (Phase 7 step 7.3)

Under `/api/v1/admin/brands/:brandId/content`. Content for every market needs the permission over the whole brand.

| Route | Permission |
|---|---|
| `GET pages`, `GET pages/:id`, `GET pages/:id/preview`, `GET pages/:id/revisions[/:n]` | `cms.view` |
| `POST pages`, `PATCH pages/:id` (names `draftVersion`), `POST pages/:id/revisions/:n/restore` | `cms.edit` |
| `POST pages/:id/publish`, `schedule`, `unpublish`, `archive`, `reopen` | `cms.publish` |
| `GET`, `POST`, `PATCH blog-categories`; `POST blog-categories/:id/{publish,unpublish,archive,reopen}` | as above; changing a published category needs `cms.publish` |

Step 7.4 adds:

| Route | Permission |
|---|---|
| `GET banners`, `GET banners/:id` | `cms.view` |
| `POST banners`, `PATCH banners/:id` | `cms.edit`; changing a published banner also `cms.publish` |
| `POST banners/:id/{publish,unpublish,archive,reopen}` | `cms.publish` |
| `GET menus[/:location]?marketId=` | `cms.view` |
| `PUT menus/:location` (names `baseUpdatedAt`) | `cms.edit` |
| `POST menus/:location/{publish,unpublish}` | `cms.publish` |

Further errors: `HOMEPAGE_EXISTS`, `BANNER_ARCHIVED`, `MENU_EMPTY` (409).

Errors: `CONTENT_INVALID` (422), `DRAFT_CHANGED`, `ADDRESS_TAKEN`, `INVALID_STATUS`, `PAGE_ARCHIVED` (409).

Publishing, unpublishing and archiving need the permission over the market of the working copy and of the version visitors see.

`publish` and `schedule` without `unpublishAt` keep an end date that is still ahead; `unpublishAt: null` removes it.

## Public content API (Phase 7 step 7.5)

No sign-in. The brand and market come from the request host; `language` must be one the market offers, and brand-wide domains add `market=<code>`. Only published content is returned. `Cache-Control: public, max-age=30`; a change reaches visitors within about 30 seconds.

| Route | Returns |
|---|---|
| `GET /content/homepage` | The market's homepage, else the brand's |
| `GET /content/pages/:slug` | A page or landing page |
| `GET /content/blog?category=&page=&limit=` | Posts, newest first |
| `GET /content/blog/:slug`, `GET /content/blog-categories` | One post; published categories |
| `GET /content/menus` | Header, footer and mobile menus; a market without its own uses the brand's |
| `GET /content/banners?placement=` | Live banners, highest priority first |

A page made for the market wins over one for every market. Sections with nothing visible left are omitted. Links come back as `{ kind, slug }`, `{ kind: "PATH", path }` or `{ kind: "EXTERNAL", url }`; the storefront builds the address. Errors: `HOMEPAGE_NOT_FOUND`, `PAGE_NOT_FOUND`, `POST_NOT_FOUND`, `CATEGORY_NOT_FOUND`, `TENANT_NOT_FOUND`, `MARKET_REQUIRED`, `MARKET_NOT_FOUND` (404), `UNSUPPORTED_LANGUAGE` (400).

## SEO API (Phase 7 step 7.6)

Under `/api/v1/admin/brands/:brandId/seo`:

| Route | Permission |
|---|---|
| `GET settings?marketId=` | `seo.view` |
| `PUT settings/:language?marketId=` (names `baseUpdatedAt`) | `seo.edit` over the brand or that market |
| `GET`, `PUT overrides/:entity/:entityId[/:language]` | `seo.view`, `seo.edit` over the brand |
| `GET issues?language=&marketId=&code=&type=` | `seo.view` over the brand, or over the market named |

Public, resolved by host: `GET /api/v1/seo/meta?type=HOME|PRODUCT|CATEGORY|COLLECTION|PAGE|BLOG_POST&slug=&language=` returns title, description, canonical, robots, `alternates` (hreflang), `openGraph` and `structuredData` (JSON-LD objects; the storefront must escape `<` when embedding them). Cached 30 seconds per brand, market and language. Errors: `SEO_NOT_FOUND` (404), `SEO_INVALID` (422), `DRAFT_CHANGED` (409).

## Redirects API (Phase 7 step 7.7)

Under `/api/v1/admin/brands/:brandId/redirects`:

| Route | Permission |
|---|---|
| `GET ?q=&source=&active=&page=`, `GET not-found?resolved=&page=` | `seo.view` |
| `POST` `{ fromPath, to, status }`, `PATCH :id` `{ to?, status?, active? }` | `seo.edit` over the whole brand |

Public, resolved by host: `GET /api/v1/seo/redirect?path=` returns `{ redirect: { to, status } | null }` (never cached; each answer is counted). The storefront asks only when it has nothing to show at the address. `POST /api/v1/seo/not-found` `{ path, referrer? }` answers 204; limited to 60 a minute. Addresses lose their query, anchor and trailing slash. Errors: `REDIRECT_EXISTS` (409), `REDIRECT_LOOP`, `REDIRECT_CHAIN` (422).

## Sitemaps, robots and product feed API (Phase 7 step 7.8)

| Route under `/api/v1/admin/brands/:brandId` | Permission |
|---|---|
| `GET seo/robots?marketId=` / `PUT seo/robots?marketId=` | `seo.view` / `seo.publish` |
| `GET feeds`, `GET feeds/:id/runs` | `seo.view` |
| `PUT feeds/:marketId/:language` `{ enabled, includeOutOfStock }` | `seo.publish` |
| `POST feeds/:id/run` | `seo.edit` |

Public, resolved by host: `GET /api/v1/seo/sitemap.xml` (index), `GET /api/v1/seo/sitemaps/:name`, `GET /api/v1/seo/robots.txt`, `GET /api/v1/seo/feed.xml`. The storefront serves them at `/sitemap.xml`, `/sitemaps/…`, `/robots.txt` and the feed address. Sitemaps list only live, indexable, translated pages that are their own canonical (10,000 per file). Feeds are rebuilt every 6 hours; a product missing something the feed needs is left out and named in the run report. Error: `FEED_NOT_FOUND` (404).

## Tracking and consent API (Phase 7 step 7.9)

| Route under `/api/v1/admin/brands/:brandId` | Permission |
|---|---|
| `GET tracking?marketId=` | `tracking.view` |
| `POST tracking` (a new version), `PATCH tracking/:id` (switch on or off) | `tracking.manage` with step-up |

Provider keys are stored encrypted and never returned; leaving one out keeps the previous value and `null` removes it. Public, resolved by host: `GET /api/v1/consent` and `POST /api/v1/consent` `{ visitorId?, analytics, marketing, policyVersion }` (30 a minute). Both answer only the tag IDs the choice allows. The visitor value is made by the server and sent back in the `X-Consent-Visitor` header, also on `POST /checkout/orders` so that the choice is noted with the order. Purchase events are sent from the server for confirmed orders only, according to that choice.

## Campaigns API (Phase 7 step 7.10)

| Route under `/api/v1/admin/brands/:brandId/campaigns` | Permission |
|---|---|
| `GET`, `GET :id`, `GET :id/audience` | `marketing.view` |
| `POST`, `PUT :id` (drafts only), `POST :id/test` (to your own address) | `marketing.edit` |
| `POST :id/schedule`, `:id/unschedule`, `:id/cancel` | `marketing.send` with step-up |

`kind` is `BROADCAST` or `ABANDONED_CART`. Only active customers with a verified address and recorded marketing consent are reached; a broadcast is limited to 10,000. Public: `POST /api/v1/unsubscribe` `{ token }` (from the link in each message). Errors: `CAMPAIGN_INVALID`, `UNSUBSCRIBE_INVALID` (422), `CAMPAIGN_STATE`, `REMINDER_EXISTS` (409).

## Money record API (Phase 9 step 9.3)

| Route under `/api/v1/admin/brands/:brandId/finance` | Permission |
|---|---|
| `GET ledger?from&to&branchId&method&kind&orderId&page&limit` | `finance.view` (rows limited to the actor's markets and branches) |
| `GET ledger/mismatches` | `finance.view` over the whole brand |
| `POST corrections` `{ branchId, day, method, amountMinor, orderId?, reason, idempotencyKey }` | `finance.reconcile` over the branch, with step-up |

`from` and `to` are market-local business days (`YYYY-MM-DD`, inclusive). The list returns `data`, `totals` (sum and count per currency, method and kind for the whole filter), `page`, `limit` and `total`. Rows are written by the system when a payment succeeds (manual or online, including money that arrives after the hold expired) and when a refund completes, in the same transaction; they are never edited. A correction is a new signed row on a past day with a reason; the same idempotency key records once (`replayed: true`).

## Cash on delivery API (Phase 9 step 9.4)

| Route under `/api/v1/admin/brands/:brandId/finance` | Permission |
|---|---|
| `GET cash/with-riders?branchId` | `finance.cash` or `finance.view` (branches the actor reaches; a `branchId` outside them gives an empty list) |
| `GET cash/handovers?status&branchId&page&limit`, `GET cash/handovers/:id` | `finance.cash`, `finance.view` or `finance.reconcile` |
| `POST cash/handovers` `{ branchId, riderStaffId, collectionIds, countedMinor, note?, idempotencyKey }` | `finance.cash` over the branch |
| `POST cash/handovers/:id/decision` `{ decision: APPROVE or CANCEL, note }` | `finance.reconcile` over the branch, with step-up; not the person who counted |
| `GET branches/:branchId/settings`, `PUT branches/:branchId/settings` `{ riderCashLimitMinor or null }` | read: any finance permission; change: `finance.reconcile` with step-up |

Finishing a cash on delivery trip (`PATCH /orders/:orderId/delivery/:assignmentId` with `status: DELIVERED`) now needs `cash: { amountMinor, reason? }` while the order still owes money: at most what is owed, with a reason when it differs. A matching count is final at once (`COUNTED`) and records each order's cash payment, receipt and money record entry; a difference is `NEEDS_APPROVAL` until approved (payments recorded plus one `CASH_DIFFERENCE` entry) or cancelled (the cash goes back to the rider). Recording cash by hand on an order whose rider collected cash fails with `CASH_THROUGH_HANDOVER` (409), and so does any other manual payment while that cash is still with the rider. If an order was paid another way before its cash was counted (an online payment, say), the count records only what the order still owed; the rest becomes a `CASH_DIFFERENCE` entry naming the order, so the branch's cash and the record agree and the customer can be refunded. The rider never counts, approves or cancels a count of their own cash, and the person who counted never decides on it (`SAME_PERSON`, 403). The same idempotency key with a different amount fails with `IDEMPOTENCY_CONFLICT` (409). Amounts are at most 1,000,000,000 minor units. Other errors: `CASH_STATE_CONFLICT` (409).

## Branch day close API (Phase 9 step 9.5)

| Route under `/api/v1/admin/brands/:brandId/finance` | Permission |
|---|---|
| `GET day-close/preview?branchId&day` | `finance.cash`, `finance.view` or `finance.reconcile` over the branch |
| `GET day-close?from&to&branchId&status&page&limit` | the same (branches the actor reaches) |
| `POST day-close` `{ branchId, day, countedCashMinor, note? }` | `finance.cash` over the branch |
| `POST day-close/:id/reopen` `{ reason }` | `finance.reconcile` over the branch, with step-up |

The preview returns the day's totals per method from the money record (`inMinor`, `outMinor`, `netMinor`), the expected cash (net cash, never below zero), how many cash counts still wait for approval, the cash still with riders (for information) and any existing close. A day can be closed once it has ended in the market's time zone and no cash count of the branch waits for approval (`DAY_CLOSE_CONFLICT`, 409); a difference needs a note and is written as a `CASH_DIFFERENCE` entry on that day. Reopening adds an entry cancelling it; closing again (version + 1) writes a new one.

## Money reports API (Phase 9 step 9.6)

All routes are `GET /api/v1/admin/brands/:brandId/reports/<report>?from&to&marketId&branchId&groupBy&compare` and need `finance.view`. `from` and `to` are market-local days, both included, at most 366 days apart; `groupBy` is `day` (default), `week` (weeks start Monday) or `month`; `compare` is `none` (default), `previous` (the same number of days just before) or `last-year`. Every figure is per currency, never added across currencies. A person whose grant is limited to a market or a branch sees only that part of the brand (orders without a branch only with a grant not limited to a branch); a `marketId` or `branchId` outside their reach finds nothing.

| Report | Reads | Returns |
|---|---|---|
| `sales-summary` | Confirmed orders on the day they were confirmed (frozen totals); refunds from the money record | `rows` per period and currency: orders, gross, discounts, delivery fees, tax, total, net sales (total less tax), refunds, cancelled orders and their total, average order; `totals`; `comparison` |
| `money-received` | The money record by business day | `byMethod`, `byBranch`, `rows` per period: received, refunded, adjustments (cash differences and corrections), net, entries; `totals`; `comparison` |
| `outstanding` | Orders placed in the period that still owe money; cash riders hold now | `summary` per currency and kind (`WAITING_FOR_PAYMENT`, `CASH_TO_COLLECT`, `PART_PAID`), `orders` (oldest first, up to 500, `ordersTotal`), `cashWithRiders` per branch and rider. An order whose cash a rider holds or whose count waits for approval is not counted again as cash to collect |
| `refunds` | Refunds asked for in the period | `byStatus`, `topReasons` (10), `refunds` (newest first, up to 500, with who asked, approved and second-approved; `refundsTotal`) |
| `tax` | Invoices and credit notes on the day they were issued | `rows` and `totals`: invoices, sales without tax, tax on invoices, credit notes, credited without tax, tax on credit notes, net tax; `markets` with their tax rate. A credit note's tax is its invoice's tax in proportion to its amount |
| `cash-days` | Branch day closes, the money record and rider handovers | `branches` summary, `closedDays`, `daysNotClosed` (days with cash and no close), `handoverDifferences` |

Staff are returned as ids, as in the other finance routes.

## Operations reports API (Phase 9 step 9.7)

Same route shape, filter and scope rules as the money reports, but they need `reports.view` (`finance.view` alone is not enough). The only money figure is the cash riders hold now.

| Report | Reads | Returns |
|---|---|---|
| `deliveries` | Finished trips (delivered or failed) of orders due in the period | `totals`, `byBranch`, `byArea` (area id and code), `byRider`: trips, delivered, on time (finished by the end of the slot, or by the end of the day without a slot, market time), late, failed, average minutes out; `failureReasons` (10) |
| `riders` | The same trips, and cash with riders now | `riders`: trips, delivered, on time, late, failed, average minutes out, `cashHeld` per currency |
| `orders` | Orders placed in the period (not drafts) | `totals`, `byStatus`, `byBranch` (with counts per status), `rows` per period, `cancelReasons` (10), `busyTimes` (weekday 0 = Sunday and hour, market time), `slots` (each active slot's capacity over the period against places booked) |
| `production` | Production tasks created in the period | `totals`, `byBranch`, `rows` per period: tasks, ready, cancelled, open, overdue (open past due), ready late, average minutes waiting before work started, average minutes preparing |

## Sales analytics API and daily summary (Phase 9 step 9.8)

Same route shape, filter and scope rules; these need `reports.view`. Orders count on the day they were confirmed and never when cancelled.

| Report | Returns |
|---|---|
| `products` | `products`, `sizes` (per variation), `extras` (add-on lines), `gifts`, `categories`, `collections` (current catalog links): quantity, orders, sales per currency, up to 200 each, best selling first |
| `customers` | `totals` (orders, new-customer orders, returning orders, customers, repeat customers with two or more orders), `rows` per period, `topCustomers` (20 per currency). `name` is filled only when the person also holds `customers.view` (`namesShown`); guests are never identified |
| `channels` | `bySource` (website, WhatsApp, phone, walk-in...), `websiteOrigins` (where website shoppers came from), `promotions` (promotion or coupon, uses, discount given) |
| `order-value` | `totals`, `bySource`, `byBranch`, `rows`: orders, items, total, net sales, average order, items per order |

A customer's first order is one with no earlier confirmed order from the same account, or, for a guest, the same email without an account.

**Daily summary (D9-08).** Older days are read from `daily_sales_summary`; yesterday and today are always read live, so a day that has just ended is right before the job has built it. A job rebuilds the last 3 ended days of every market every 15 minutes, plus any day with an order changed since its last run; the first run after the API starts goes back 35 days, so days missed while nothing ran are built again. Without `REDIS_URL` the API runs the job itself on a timer. Closing a branch day rebuilds that day. `POST reports/summary/rebuild` `{ from, to }` (at most 366 days; needs `finance.view` over the whole brand; audited) rebuilds a brand's days on request. Run it once over past days after the finance migration is applied.

## All-brands reports (Phase 9, D9-04)

`GET /api/v1/admin/reports/:report?from&to` runs one report over every brand. Only for people whose grants give the report's permission (`finance.view` or `reports.view`) over the whole of every brand; a brand, market or branch grant gets `403`. Each brand's report runs on its own, under its own row-level security, then:

- `byBrand`: each brand's headline figures (`totals`, `summary`, `byStatus`, `branches` or `bySource`, by report);
- `combined`: those figures added up, grouped by their text fields (currency, method, status), so currencies are never added together; averages, percentages and rates (`average…`, `…Percent`, `…Rate`, `…PerOrder`) are not added;
- `brands`: id and name of every brand.

Riders and Products have no figures that can be added (`combined` and `byBrand` are `null`). Market and branch filters do not apply; exports stay per brand.

## Exports API (Phase 9 step 9.9)

Under `admin/brands/:brandId/exports` (D9-07). Files are CSV in UTF-8 with a byte order mark (Excel shows Arabic correctly), CRLF line ends, money in the currency's normal units ("123.45"), and text a spreadsheet would run as a formula prefixed with `'`.

| Method and path | Permission | What it does |
|---|---|---|
| `POST /` `{ kind, filter, includePersonalData }` | `finance.export` (sensitive, step-up) plus the report's own permission (`finance.view` for the money record) | Asks for a report or money record (`ledger`) export. Up to 3 waiting per person |
| `POST /orders` `{ filter, includePersonalData }` | `orders.export` (sensitive, step-up) plus `orders.view` | The order list of the period |
| `GET /` | the export permissions | Your own exports of the brand, newest first |
| `GET /:exportId/file` | yours only | The file, within 24 hours; recorded as downloaded |

- `filter` is the report filter (`from`, `to`, optional `marketId`, `branchId`, `groupBy`, and for the money record `method` and `kind`). The file covers only the markets and branches where the person may both read the data and export it: someone who views the whole brand but exports one branch gets that branch.
- A file lists every row (up to the limit below), not only the first 500 a screen shows. Building may take up to 2 minutes.
- `includePersonalData` needs `customers.view` and adds names, phones and addresses (order list) or top customer names (customers report).
- The file is built by the `exports` job; without a job queue it is built during the request. It is built with the requester's permissions at that moment, so a permission taken away in between stops it (`FAILED`).
- More than 100,000 rows fails with "choose a shorter period". A build cut off by a restart is marked failed after 30 minutes.
- Files are removed after 24 hours by a sweep every 5 minutes (`EXPIRED`); the row stays as the record.
- Asking (`export.request`) and downloading (`export.download`) are written to the audit log.

## Tenant resolution [Approved]

Brand is derived from the trusted domain→brand mapping (and authenticated context). Headers/body/query IDs for brand are ignored or validated against the resolved context. See [MULTI-STORE](MULTI-STORE.md).

## Authorization [Approved]

Guard checks: (1) authenticated actor type, (2) required permission(s), (3) the target record's brand/market/branch inside the actor's assigned scope. Sensitive actions (refund approval, payment config, role changes, data export) require additional controls and audit entries ([SECURITY](SECURITY.md)).

## Versioning [Proposed]

URL major versions (`/v1`); additive changes within a version; deprecation window before removal.

## Open

Cursor vs offset pagination defaults; public API-key scheme for integrations; rate limit numbers; GraphQL is **not** planned.

## Admin overview (Home)

`GET /api/v1/admin/brands/:brandId/overview?branchId=&date=`, permission `orders.view`, read only. `date` defaults to today in the brand's market time zone. Returns `today` (orders, same-day count, sales per currency), `attention` (due and not started, waiting for payment, due without a driver, published products without a price; the last is `null` without `products.view`), `slots`, `branches` and `bestSellers` (7 days). All order figures are limited to the caller's markets and branches. The order list also returns `deliveryArea`, `slotStart` and `slotEnd`.
