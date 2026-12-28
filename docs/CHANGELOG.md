# Changelog

Records important project changes. Newest first.

## 2026-12-28 — Git and GitHub workflow for Claude Code

[CLAUDE.md](../CLAUDE.md) now holds the owner's Git and GitHub workflow for this project: feature branches, checks before a push, pull requests, and merging or deploying only with the owner's approval. A Claude Code hook (`.claude/hooks/guard-git.mjs`) blocks pushes to `main`, `master` and `production`, force pushes and visibility changes, and asks before a merge. Its tests run with `node --test .claude/hooks/guard-git.test.mjs`. No application code changed.

## 2026-12-26 — Phase 9 approved, Phase 10 started

The owner approved Phase 9 and the Phase 10 plan (testing and Matilda Flower launch); see [DECISIONS](DECISIONS.md).

Step 10.1: browser tests for the storefront (`apps/storefront/e2e`, run with `pnpm --filter @matilda/storefront test:e2e`). They add their own shop data to the test database and buy a product with cash on delivery from the product page to the thank-you page in a real browser; they also check both languages, "not found", robots.txt and accessibility on a computer and a phone. All 6 pass. See [TESTING](TESTING.md#storefront-browser-tests-phase-10-step-101).

Step 10.2: GitHub checks on every pull request and push to main (format, lint, types, unit tests, builds, dependency audit, secret scan, database tests with PostgreSQL and Redis). The audit's one high advisory, in mysql2 under the Prisma CLI, is fixed with an override.

Step 10.3: production images for the API, storefront and admin from one `Dockerfile`, with health checks (`/api/v1/health` for the API, `/api/health` for the two web apps) and a settings check at start-up in all three. In staging and production the API now also needs Redis and the real admin address and refuses placeholder values from .env.example. `node infrastructure/docker/check.mjs` starts all three against a clean database and checks them. See [DEPLOYMENT](DEPLOYMENT.md#container-images-phase-10-step-103).

Step 10.10, first part: the audit log is sealed every night (D10-08), one chained SHA-256 fingerprint per UTC day with a copy of its entries in `AUDIT_SEAL_DIR` (`/data/audit-seals` in the API image); `pnpm --filter @matilda/api audit:verify` checks the database and the copies against the seals. The admin sends a Content-Security-Policy, Cross-Origin-Opener-Policy and, in production, Strict-Transport-Security. See [SECURITY](SECURITY.md#audit-approved).

Step 10.12, first part: the old matildaflower.com sitemap (152 addresses) crawled into a proposed redirect map for the owner to approve. See [migration](migration/README.md).

## 2026-12-24 — Phase 9 review: access, cash and export fixes

A second check of Phase 9 found these, now fixed:

- **Access:**
  - Asking Cash with riders, Handovers or Closed days for a branch the person does not work in returned that branch's cash and days. Such a request now returns nothing.
  - An export covers only the markets and branches where the person may both read the data and export it. Before, being able to export one branch was enough to export them all.
- **Cash at the door:**
  - While a rider holds an order's cash, no other payment can be recorded by hand.
  - If the order was paid another way before the cash was counted, the extra cash goes into the money record as a difference naming the order, instead of going missing.
  - The rider can no longer count, approve or cancel a count of their own cash.
- **Exports:**
  - Files list every row; they stopped at 500 rows, or the top 200 products or 20 customers.
  - Report files follow "Show by", and the Transactions file follows its Method and Type filters.
  - Building may take up to 2 minutes instead of 5 seconds.
- **Daily sales summary:**
  - Reports read yesterday live as well as today, so a day that has just ended is never empty.
  - The first run after the API starts goes back 35 days, and later runs pick up every order changed since the last run.
  - Without Redis, the API runs the summary itself.
  - One brand's rebuild no longer holds up day closes in other brands.
- **Speed:** three new order indexes (migration `report_order_indexes`) for orders by the time they were placed, and for the summary's look across brands.
- **Screens:**
  - Small negative amounts read "AED -0.50", not "AED -.50".
  - "Cash counted" follows the deliveries ticked until you type your own figure.
  - Accept and Recount are hidden from the person who counted and from the rider.
  - A new Rider cash limit form on Cash from riders.
  - Today, This week and the day close use the market's calendar, not the computer's.
  - The report branch list follows the chosen market.
  - Day close shows a loading line, says when you may only look, and takes you to a day picked from the list.
  - Totals show their currency when there are several.
  - The correction form no longer starts empty if branches load late.
- **Money checks:**
  - Finance amounts stop at 1,000,000,000 minor units, so a mistyped figure gets a clear error instead of a server error.
  - Repeating a correction or a count with the same key but a different amount is refused.
  - A correction for an order with no branch must use a branch of that order's market.
- **Not changed, for the owner to decide:**
  - Refunds on cash-on-delivery orders are always recorded as cash.
  - "The period before" is the same number of days just before.
  - Outstanding lists only orders placed in the period.
  - Net sales is the total less tax.

## 2026-12-23 — Smaller pictures: AVIF, shrinking before upload, upload progress

- **AVIF:** every picture size is now also made in AVIF, about a third smaller than WebP and the same to the eye; the shop offers AVIF first and WebP to browsers without it. `media:avif` added the copies to the 191 development pictures. Numbers in [PERFORMANCE.md](PERFORMANCE.md#pictures).
- **Shrinking before upload:** the admin makes photos over 3,200 pixels or 2.5 MB smaller in the browser before sending them, so uploads are quicker and very large phone photos are no longer refused.
- **Upload progress:** the picture library, the several-pictures upload and the extras photo show a progress bar, then "Optimising for the shop" while the server makes the sizes.
- The product card's photo slideshow now works with the AVIF pictures (its styles no longer depend on photos sitting side by side).

## 2026-12-21 — Phase 9 tested: finance migration applied, problems found and fixed

All database tests, the 56 admin browser tests and the reports speed check pass. The finance migration is applied to the development database. (Notes below saying "not yet tested" or "not yet applied" describe the day they were written.)

- **Reports speed:** rebuilding the daily sales summary for 50,000 orders took 49 seconds and now takes under 2. The guest's first-order lookup could not use its index under row-level security (new migration `first_order_index`), and the rebuild read all orders again for each day.
- **SKU already used:** a SKU clash between a product and a variation now says so. It used to say "That combination already exists", because Prisma hides the database's own message.
- **"Can't reach the server":** the API closed idle connections after 5 seconds, sometimes just as the admin reused one. It now keeps them for 65 seconds.
- **Loading permissions and roles** (seed and deployment) may take up to a minute instead of failing after 5 seconds on a busy machine.
- **Accessibility:** the link in a product's extras panel is underlined, and the attribute values list no longer claims to be a table row.
- **Tests:** several relied on data left by other tests, on old labels, or edited an order that is frozen once placed; two newer routes are now covered by the access tests. `E2E_ADMIN_PORT` runs the browser tests on another port.

## 2026-12-18 — Phase 9 check: all-brands reports, Refunds and Documents in Finance

- **All brands:** with "All brands" chosen in the top bar, every report shows each brand's figures side by side and added up, only within the same currency. It is open to people with access to the whole of every brand.
- **Finance menu:** Refunds and Documents moved from Orders to Finance, at the same addresses.
- **Fixes from the check:**
  - Working out new against returning customers no longer reads all of a brand's orders for every order; two indexes were added to the finance migration before it is applied.
  - Phone numbers in CSV files no longer get a leading apostrophe.
  - Exports shows in the menu only for people who may export.
  - A correction uses the currency of its branch's market.
  - Day close lists all of the last 60 days.

## 2026-12-18 — Steps 9.9 to 9.12: exports, Finance and Reports screens, hardening

- **Exports (9.9):** every report, the money record and the order list can be exported as a CSV file that opens correctly in Excel, including Arabic.
  - Files are prepared in the background and kept for 24 hours for the person who asked.
  - Exporting asks for a fresh two-factor code and is recorded in the audit log.
  - Customer names, phones and addresses are included only when asked for, and only for people who may view customers.
- **Finance screens (9.10):** a new Finance section.
  - **Transactions:** the money record with totals by method, orders where the record and the payment differ, and corrections.
  - **Cash from riders:** what each rider holds, counting it at the branch, and approving differences.
  - **Day close** and **Exports**.
- **Reports screens (9.11):** a new Reports section with all 14 reports.
  - Filters for period, market and branch, grouping by day, week or month, and a comparison with an earlier period.
  - Small trend bars drawn in our own code (no chart library), and an Export button on every report.
  - Home now shows sales for today, this week or this month.
- **Hardening (9.12):** tests for:
  - two people counting the same cash, or closing the same day, at the same moment;
  - money either side of midnight in Dubai;
  - one brand's reports and exports staying away from another brand;
  - a permission taken away before a file is built.
  - There is also an opt-in speed check with 50,000 orders.
- Database and browser tests are written but not yet run (Docker is down).

## 2026-12-18 — Step 9.8: sales analytics and the daily summary

- Four sales reports for people with `reports.view`:
  - **Products:** best sellers by quantity and money, with sizes, extras, categories and collections.
  - **Customers:** new against returning customers, repeat customers, and top customers. Names show only to people who may view customers.
  - **Channels:** orders by channel, where website shoppers came from, and the promotions and coupons used, with the discount they cost.
  - **Order value:** average order value and items per order, by channel and branch.
- A daily sales summary now keeps finished days ready for reports; today is always read live. It is rebuilt every 15 minutes for recent days and for days with recently changed orders, when a branch day is closed, and on request.
- The sales summary report (step 9.6) now reads finished days from the daily summary.
- After the finance migration is applied, run the rebuild once over past days.
- Not yet tested against the database (Docker is down).

## 2026-12-18 — Step 9.7: operations reports API

- Four operations reports for people with `reports.view`:
  - **Deliveries:** trips on time (finished before the end of their slot), late and failed, with the failure reasons, by branch, area and rider.
  - **Riders:** each rider's trips, average time out and the cash they hold now.
  - **Orders:** orders by status and branch, cancellation reasons, the busiest weekdays and hours, and delivery slots used against their capacity.
  - **Production:** waiting and preparation times, and tasks that were ready late or are overdue.
- Like the money reports, each is limited to the person's markets and branches.
- Not yet tested against the database (Docker is down).

## 2026-12-18 — Step 9.6: money reports API

- Six money reports for people with `finance.view`: sales summary, money received, outstanding, refunds, tax, and cash days. Each one filters by period, market and branch, and can be grouped by day, week or month.
- Sales and money received can be compared with the period just before or the same dates last year.
- Sales count confirmed orders on the day they were confirmed, from their frozen totals; money comes from the money record; tax comes from the invoices and credit notes issued.
- Totals are always per currency.
- A person limited to a market or a branch sees only that part of the brand.
- Not yet tested against the database (Docker is down); the report screens come in step 9.10.

## 2026-12-18 — Step 9.5: branch day close

- After a day has ended (in the market's time zone), a branch person with `finance.cash` sees the day's money in and out per method from the money record and the cash the branch should hold, enters the cash counted and closes the day. A difference needs a note and is written into the money record on that day.
- A day cannot be closed while a cash count of the branch waits for approval. Cash still with riders is shown for information.
- Someone with `finance.reconcile` can reopen a closed day with a reason; the difference is cancelled in the money record and closing again writes a new version. Nothing is edited; earlier totals stay in the audit log.
- The finance migration (not yet applied) now lets a day close's difference land on the closed day.
- Not yet tested against the database (Docker is down).

## 2026-12-18 — Step 9.4: cash on delivery from rider to branch

- Marking a cash on delivery trip as delivered now asks how much cash was collected, filled in with the amount due; a different amount needs a reason. The cash is then "with the rider".
- A branch person (`finance.cash`) counts a rider's cash for the chosen deliveries. When the count matches, each order is marked paid, its receipt issued and the money record written at once. A difference waits for someone else with `finance.reconcile`, who approves it (the difference goes into the money record) or cancels it for a recount.
- Each branch can have a rider cash limit; riders holding more are flagged (a warning, not a block).
- Cash a rider collected can no longer also be recorded by hand on the order, so it is never counted twice.
- Not yet tested against the database (Docker is down); the finance screens come in step 9.10.

## 2026-12-18 — Step 9.3: the money record is written with every payment and refund

- Recording a manual payment, an online card payment (also when the money arrives after the hold expired) and completing a refund now each add one row to the money record in the same step, so the record always agrees with the payments. Doing the same thing twice adds nothing.
- Card payments are recorded as online card, cash on delivery as cash, and staff-recorded payments with the method chosen.
- New finance API: the money record by business day with totals by method, a list of orders whose record differs from their payment, and corrections (with a reason, `finance.reconcile` and step-up). See `docs/API.md`.
- Database tests extended (refunds, manual payments) but not yet run, because Docker is down.

## 2026-12-18 — Step 9.2: finance schema and migration

- Schema approved by the owner. New tables: the money record (`finance_entry`, never edited or deleted, one row per payment, refund, cash difference or correction, each on the market's local day), rider cash (`cash_collection`, `cash_handover`), branch cash limit (`branch_finance_setting`), branch day close (`branch_day_close`), daily sales totals (`daily_sales_summary`) and exports (`export_job`). Each brand sees only its own rows.
- The database enforces: refunds negative and receipts positive; a reason for differences and corrections; a handover expects exactly the cash attached to it; a difference is approved by someone other than the counter; collected cash cannot be edited; a day is closed only after it ends and reopened only with a reason.
- Past payments and refunds are copied into the money record when the migration runs; `finance_ledger_mismatches()` lists any order whose record differs from its payment.
- Not yet applied or tested against the database (Docker is down).

## 2026-12-18 — Phase 9 approved; step 9.1 (finance foundations)

- Phase 9 plan (finance and operational reporting) approved with D9-01 to D9-12. Card payment (8.8) and email sending (8.11) moved to later.
- Permissions: `finance.cash` (count riders' cash, close a branch day) and `finance.reconcile` (approve differences, corrections, reopen a day; needs step-up). Exporting orders now needs step-up like exporting finance data. Finance Manager and Branch Manager templates updated; existing roles keep their settings, so add the new permissions in Settings, Roles where wanted.
- Shared contracts in `packages/validation` (`finance.ts`): money methods, ledger entry kinds and signs, the market-local business day, cash collection, handover and day close states, the list of reports with the permission each needs, report periods (at most 366 days) and exports. The manual payment form now uses the shared method list.
- Empty `finance` and `reports` modules in the API, ready for the schema in step 9.2.
- Lint no longer checks the static design mockups in `docs/design`; one catalog file reformatted.

## 2026-12-17 — Orders made clearer for coordinators; short page explanations

- Order page: a "Next step" line under the title says what to do now (waiting for payment, choose a branch, prepare and assign a rider, out for delivery, delivery failed, ready for pickup), says when the order is late, and how much cash the rider collects for cash on delivery. "Assign a rider" is the main button when an order needs one.
- Plain words everywhere: "Waiting for payment", "Cash to collect", "Part paid", "Delivery failed", "Ready for pickup", "Cash on delivery". Delivery times read "Mon 14 Dec, 1–3 PM" (Today and Tomorrow where it applies) instead of "2026-12-14 13:00–15:00".
- Order list: progress reads "Late, not started", "Today, rider assigned" and so on instead of a red "Not started" on every order; "Taken via" and "Came from" replace "Channel" and "Origin".
- New order: numbered steps (where and how, items, customer, recipient and delivery, card message), "Same as customer" for the recipient, related fields side by side, and a note on what happens after the order is created. Delivery times are grouped by day as choices showing the fee or "Free".
- Sizes and options show their names (for example "Number of stems: 18") instead of stock codes in New order, Stock, Transfers and Branch assignment. An order item without a chosen size now says "choose the size or option" instead of the server's "Variation not found".
- Deliveries, Production and Refunds explain where their rows come from and what to do when they are empty.
- Inventory, Customers, Promotions, Campaigns, Content and Search & SEO pages each have a one-line explanation. The Campaigns warning about email shows only when no email sending is set up, with a link to Email sending.

## 2026-12-17 — Admin settings screens made easier to follow

- Email: order-alert addresses containing the letter "s" (for example sales@…) were refused and typed lists were cut at every "s"; the address check now works. The Save button reads "Save alert addresses".
- Settings: each item shows a one-line description of what it is for; Delivery setup (the checklist) is listed first under Delivery.
- Payment settings: "Set up a payment method" opens on a method that is not on yet, and each live method has a Change button that starts from its current name, zones and order limit (card keys are always typed again). Replaced settings are hidden behind a "Show replaced settings" box. The shopper-facing name leads the list.
- Tracking: codes and the optional server keys are separate sections with a short explanation, "Tracking is switched on" replaces "Use these settings", and saving shows a confirmation.
- Search settings: a short explanation of title patterns and business details, and saving shows a confirmation.
- Markets and Branches: examples and help for time zone, currency and language; currencies and languages read "AED (default)" instead of an asterisk.

## 2026-12-17 — Admin home dashboard tidied

- The four figures sit in one bordered strip with equal heights; sales and average order compare with the same weekday last week, and "For delivery today" shows "x of y orders".
- A date line under the title; grey placeholder blocks while the figures load, instead of a line of text.
- Every panel has the same header (title, rule, period or link on the right). "Needs your attention" shows a count and full-row links.
- Delivery slots: times no longer wrap, counts line up on the right, and the legend sits under the bars.
- By branch, Where orders came from and Best sellers say which period they cover; a best seller links to its product.
- Delivery methods and fees: the "Fees by zone" list no longer shows "No fees yet" when the fees load before the zones; each fee and the fee form's method list name the kind (Same day, Next day, Scheduled).
- Development database only: Dubai had a Same day fee but no Next day or Scheduled fee, so "Tomorrow" and later dates offered no times. Both were added at AED 0 through the admin.

## 2026-12-14 — Admin catalog screens made easier to use

- Extras: choices are a compact list with price, limit and warnings for a missing photo, Arabic name or price, and two buttons to add one ("Add a new choice", "Add one of your products"). A product-only set has English and Arabic headings and a "Customers must choose one" switch.
- A product used as a choice shows its own name, photo and price; its sizes are picked from tiles.
- Categories, collections and tags: English and Arabic panels, each flagged when the name is missing, with the shop address shown under the web address.
- Attribute values are edited in place (colour, English, Arabic), with Save and Undo on a changed row.
- Sizes and prices: the price and SKU boxes no longer stretch across the table.

## 2026-12-12 — Storefront final pass (step 8.13, second round)

- The API refuses checkout (`CARD_MESSAGE_REQUIRED`) when a card is in the cart and no message was written, at checkout start and at order placement.
- Account, password, checkout, thank-you, order detail and tracking pages checked in a browser with test accounts and cash-on-delivery test orders (English desktop, Arabic phone). Fixed: the "Change password" button's label spilling out of its border; an order total wrapping in Arabic; footer headings out of order for screen readers.
- Keyboard: Tab now goes from an open header menu into its links and on to the next menu; the city list takes focus when opened; tabbing into the search box no longer opens the search panel, and the box takes typing again after the panel closes.
- Cart, checkout, search, tracking, thank-you and account pages have their own tab titles, in the shopper's language.
- An empty cart or checkout is drawn empty from the server: layout shift went from about 0.25–0.37 to 0.
- Development database only: three duplicate products archived (their categories added to the kept copy) and draft Arabic labels added for categories, collections, filter values and extras (`data/import/arabic-drafts.sql`, not committed).

## 2026-12-12 — Archived products off the everyday list

- The staff product list leaves out archived products unless the Archived view asks for them. This also applies to the All and Needs attention counts, the admin search box and the product picker for manual orders.

## 2026-12-12 — Storefront final pass (step 8.13, first round)

- Automated WCAG 2.2 A/AA and sideways-scroll checks on 68 page views (English and Arabic, 360px and 1280px): no findings.
- Mini cart: add-ons take the full width beside the photo instead of a narrow column. Product page: the price on the add button no longer breaks apart on phones.
- Speed: the home slideshow fetches only the first photo with the page; checkout reserves its height while loading (with a filled cart, layout shift went from 0.10 to 0.00 on an emulated phone).
- The six studio photos are served by the shop (WebP, 1600px) instead of hotlinked from the old website; home page largest paint on an emulated 4G phone went from 5.6s to 1.7s.
- Security: storefront sends a Content-Security-Policy (`base-uri`, `object-src`, `frame-ancestors`, `form-action`). CCAvenue (8.8) must be added to `form-action`. `pnpm audit --prod` found no known vulnerabilities.

## 2026-12-10 — Extras admin redesign

- Extras sets have their own page (`/extras/:id`): choices as photo cards (add, click to edit, reorder), a plain-language "Where it shows" panel (every product or chosen categories, collections and products, leave-offs, a season, suggest elsewhere) with a one-sentence summary, and simple optional/required rules.
- A choice is edited in one panel: photo (upload in one step or pick from the library), name, price with currency, most per order. A product choice shows its photo and sizes with prices and follows the product name.
- The product's Extras panel lists library sets with a switch each, "Add a set", and "Only for this product" using the same cards.
- API: `GET .../extras/product-cards?ids=` (name, photo, variations, prices); set lists return photos of product choices; media upload accepts `reuse=true` to return the picture already in the library.

## 2026-12-10 — Extras library

- Extras are shared sets assigned to the whole brand, a category, a collection or a product, with dates for seasons and hide rules (new table `addon_assignment`; `addon_group.product_id` is optional; `addon_item.media_asset_id`; migrations `extras_library`, `addon_item_image`, `extras_cart_check`).
- API: `/admin/brands/:brandId/catalog/extras` (list, create, update, assign, delete, per-product overrides). The public product detail lists each set with its `level`, `matched` and pictures. Pricing uses the same resolver.
- Admin: Products → Extras (table and editor with photos, prices, places, dates); the product's Add-ons tab shows the shared sets that reach it.
- Storefront pop-up: the sets for the product first, then the rest; tabs, search, photos; the cart and checkout show each extra with its photo and price.
- `consolidate-extras` merged the identical per-product balloon and card groups into two library sets; the WooCommerce importer now writes library sets.

## 2026-12-10 — Shorter checkout with a final review

- The checkout order summary lists the extras chosen in the pop-up (balloons, cards) as their own priced rows under their bouquet; the bouquet row shows its own price. The cart page and mini cart do the same: the price on the right is the bouquet alone and each extra has its own priced row (`line-extras.tsx`).
- Steps: Recipient, Delivery time, Card message (only when a card is in the cart), Your details, Review and pay.
- The last step lists everything entered (deliver to with phone, address and driver note; time; card message and sender; your details), each with Edit, above the payment choice and Place order.
- Optional fields are quiet links until wanted: "Add a note for the driver", "Add a note for us". "From" on the card is marked optional and hidden when the name is kept off the card.
- A card in the cart needs a message before continuing (checked in the browser; not yet enforced by the API).

## 2026-12-10 — Storefront polish

- Adding to the cart opens the mini cart after the photo lands (no more small toast); failures still show a message.
- Switching language is a soft navigation: the outer `<html>` moved to `app/layout.tsx` (language from the `x-matilda-path` header) and `HtmlLanguage` updates `lang` and `dir`, so there is no page reload.
- Search panel: the skeleton shows only for answers slower than 350 ms and earlier results stay until new ones arrive, so a quick "no match" no longer flashes.
- Search results page: with no filters set, the empty-state button is "Clear search" and returns to all bouquets; "Clear filters" still clears filters.
- Checkout: a card with no message shows a note to write it (the message box was already there, prefilled from the product popup).
- Footer: "Cookie settings" now sits on the same line as the other links.

## 2026-12-10 — Footer pages, journal SEO, delivery areas section

- Published Matilda Flower pages: Delivery areas and times, Questions and answers, Contact us, Our story, Corporate orders (English and Arabic), and a first journal post ("How to keep your flowers fresh for longer") with the topic "Flower care". Written from the facts on the current matildaflower.com; created through the content services by `apps/api/src/cli/flower-pages.ts` (re-run with `--update` to apply wording changes).
- New content section "Delivery areas": lists the places the market delivers to and today's order-by time, read live from Delivery settings.
- SEO: FAQPage structured data for pages and posts with questions; the journal list has topic filters, per-page canonical addresses, language links, social data, Blog and breadcrumb structured data; unknown topics answer 404.
- Tests: SEO tests updated for the `/product/<name>` and root-level page addresses.

## 2026-12-10 — Pages, journal, cookie choice and launch polish

- Pages written in the content editor render at `/<name>`; the journal at `/blog` and `/blog/<name>` (list with paging, post with date, author and cover).
- The home page always has SEO data (canonical, language links, Organization), even without a homepage in the content editor; the description falls back to the brand's own line until one is set in SEO settings.
- Cookie choice: a corner card asks once (Accept all, Only necessary, Choose), "Cookie settings" in the footer reopens it; the choice is recorded by the API and only the tags it allows (GA4, GTM, Meta Pixel) are loaded. Orders note the choice through the `X-Consent-Visitor` header.
- Loading: route `loading.tsx` removed from pages that can be missing or moved (they made a missing page answer 200 and an old address redirect only in the browser). Instead the next page's skeleton shows the moment a link is followed (`nav-skeleton.tsx`). Cart, checkout and search keep their loading screens.
- Square favicon and Apple icon cut from the MF mark; "Journal" in the footer; home promise card now says "Add a greeting card and we handwrite your message."
- Fixes: cookie switches mirror in Arabic; the search panel input has a name for screen readers; skeletons no longer add a second heading. Journal pages past the last answer 404 and each list page has its own canonical address; the post breadcrumb is named in Arabic; withdrawing cookie consent reloads the page so tags already running stop. `Cross-Origin-Opener-Policy` header, and HSTS in production (this host only, not subdomains).

## 2026-12-09 — Skeleton loading

- Each loading screen is built with its page's own classes (listing, product, cart, checkout, account, home), so blocks sit where the content lands. Shimmering placeholder blocks (`.sk`, `components/skeletons.tsx`) replace loading text: in the search panel while results arrive, and while the next page loads (see 2026-12-10). They respect reduced motion.

- The mini cart and the cart page show skeleton lines while the cart loads; the "Loading…" word and the "…" on the load-more button are gone.

## 2026-12-09 — Live search panel

- Clicking the header search box (or the search icon on a phone) opens the search panel from the design: popular searches, new arrivals, and products matching what is typed as the visitor types (no page load, arrow keys, Enter, Escape). The hint text no longer overlaps what is typed. Served by `/api/v1/search`, which asks the catalog API.

## 2026-12-09 — Pages have no parent address

- A published page is at `/<name>` (`/ar/<name>`), like a category, instead of `/pages/<name>`. The old `/pages/<name>` address redirects permanently. Footer links and sitemaps follow (`storefrontPath`, storefront `href`).
- Categories and pages share the root, so neither can take the other's address nor a shop word (cart, checkout, account, search, product, collections, blog...): publishing a page or saving a category now refuses a clash. Blog posts stay under `/blog`, collections under `/collections`.

## 2026-12-09 — Storefront SEO wired up

- Pages now carry the API's SEO data (`/seo/meta`): title, description, canonical address, language links, social (Open Graph, Twitter) data and structured data (product with sizes and prices, breadcrumbs, organisation on the home page). Product, category, collection and home pages (`apps/storefront/src/lib/seo.tsx`).
- Product structured data includes the star rating from approved reviews when the Reviews switch is on.
- `/robots.txt`, `/sitemap.xml` and `/sitemaps/<name>` are served by the storefront from the API. Until `STOREFRONT_INDEXABLE=true`, robots.txt disallows everything and every page is noindex.
- Unknown addresses first ask the API for a redirect staff set up (301/302), otherwise show "not found" and note the address for staff.

## 2026-12-09 — Product address is /product/<name>

- Product pages moved from `/products/<name>` to `/product/<name>` (also `/ar/product/<name>`), matching the WordPress address already indexed. The old `/products/...` address redirects permanently (308). Sitemaps, language links and every storefront link use the new address through `storefrontPath` (packages/validation) and `href` (storefront).
- Product page: the delivery day and time picker (real availability for the chosen size and city); checkout opens on the chosen time.

## 2026-12-09 — Order note and written card are separate

- Product page: "Add a note" (free, always available) replaces "Card message / Free". The note is kept until checkout, where it is the order note (`instructions`, already stored by the API and shown on the account order page).
- Checkout step 3 is "Add a note"; when the cart holds a card (an add-on from the group keyed `cards`, see `apps/storefront/src/lib/card.ts`) it becomes "Card and note" and also asks what to write on the card. Without a card nothing is written on a card.
- No API or schema change.

## 2026-12-09 — Feature switches (Super Admin)

- Settings → Features on or off: Super Admin switches storefront features per brand. First two: Product reviews and Newsletter sign-up. A feature without a saved switch is on, so nothing changes until it is switched off. Permission `features.manage` (sensitive); changes are audited. Table `brand_feature` (migration `20261209170000_brand_features`).
- Reviews off: product pages hide the rating and reviews, the public reviews list answers empty, customers cannot write reviews, moderation in admin still works, and nothing is deleted. The storefront context now carries `features`; the storefront sees a change within about 30 seconds.
- Add a feature by adding one line to `modules/features/feature-catalog.ts` and checking `featureOn` where it works.
- Fixes found while checking: the role-name test failed because the code compared the Super Admin role by key; it now uses the role's locked flag (only Super Admin is locked). Product pages no longer show the same description twice. Lint errors in the review form and the messages screen fixed.

## 2026-12-09 — Product reviews (Phase 8 step 8.10)

- Customers who received a product (order delivered or collected, or completed) can review it once: 1 to 5 stars, optional title and text, English or Arabic. Reviews wait for staff approval (decision D8-04). Shoppers see first name and last initial only.
- Product page: rating line under the name, rating summary with bars, approved reviews, and the write-a-review form for signed-in buyers (others see why they cannot).
- Admin: Products → Reviews with Waiting, Shown, Not shown and All; approve, reject or hide. Permissions `reviews.view` and `reviews.moderate` (moderate already existed); given by default to Operations Manager, Marketing and SEO Manager and Customer Support.
- API: public `GET /catalog/products/:id/reviews`, customer `/customer/reviews`, admin `/admin/brands/:id/reviews`. Migration `20261209150000_product_reviews`. Not yet: review-request email after delivery, photos, pagination beyond the latest 10, rating on product cards and search-engine rating data (step 8.12).

## 2026-12-09 — Email module (SMTP, branded emails, staff alerts)

- Per-brand SMTP settings (password encrypted, never shown), sender name/address, reply-to, logo, accent colour, footer; a platform default sender for staff emails and brands without their own; send-test button recording the last result. Admin → Other → Email (tabs: This brand, Order alerts, Default sender).
- Branded HTML emails (table layout, English and Arabic right-to-left, plain-text twin, buttons from `[Label](link)` lines). Account emails now come from templates: confirm email, account exists, welcome, reset and changed password, deletion requested, staff invite and reset. Customer order emails use the same look; Arabic built-in wording for customer and account events.
- Staff alerts to chosen addresses: new order, cancelled, payment failed, refund requested (low stock later).
- Marketing emails carry an unsubscribe link in the footer and the plain text.
- Permissions `email.view` and `email.manage` (sensitive). Messages screen lists the new events and variables (`brandName`, `link`, `expires`) and previews the finished page.
- Without SMTP settings, mail is only written to the server log; in production queued order emails fail and retry instead of being lost silently. Migration `20261209120000_email_module`.

## 2026-12-09 — Checkout for signed-in customers

- Signed-in checkout: saved addresses to choose from (default pre-selected) or a new one with "Save this address for next time"; name, email and mobile are filled in; "Signed in as … / Sign out" line. Guests are unchanged. Mockup: `docs/design/storefront-mockups/checkout-signed-in.html`.
- Fix: a signed-in customer's cart and checkout calls now send the CSRF token (the API requires it); before, adding to the cart while signed in failed.
- Thank-you page: a guest can choose a password to create an account with the order's email. When they confirm the email, guest orders of that brand with the same email are attached to the account (API `verifyEmail`).

## 2026-12-09 — Built-in roles are editable

- Super Admin (anyone with `roles.manage`) can now change the permissions, name and description of the built-in roles (migration `20261209110000_editable_system_roles`). Super Admin itself stays fixed, and built-in roles cannot be created or deleted in the app. The seed gives a built-in role its default permissions only when it is first created, so edits survive; new permissions added to the catalog later are not forced onto edited roles. Changes are audited and nobody can add a permission they do not hold.

## 2026-12-09 — Signed-in account area

- Storefront: orders list, one order (items, totals, delivery, card message, invoice link, progress bar when the market has tracking on), my details (name, mobile, email language, marketing choice, password change, delete account) and saved addresses (add, edit, make default, remove), English and Arabic, to the approved panel mockup.
- API: customer saved addresses `/customer/addresses` (brand and customer scoped, emirate must be an active delivery area of the brand, max 10); customer order lines now carry `productId` so photos can be shown.
- The CSRF token from sign-in is kept in a script-readable cookie `mf_csrf` set by the storefront customer route and sent back as `X-CSRF-Token`; the route handler allowlists methods and paths.
- Date and time text helpers moved to `lib/dates.ts`.

## 2026-12-09 — Order tracking on or off per market

- New market setting `orderTrackingEnabled` (migration `20261209100000_market_order_tracking`, default on), changed in the admin market screen by anyone with `markets.manage`. Off: the guest order lookup answers as for an unknown order, the storefront hides the Track an order links and the Track order button, and `/track` is not found.

## 2026-12-09 — Account area mockup

- Panel version: `docs/design/storefront-mockups/account-area-panels.html` (the list layout on a light page, each order, address and section in its own white panel with a light border).
- Card version for comparison: `docs/design/storefront-mockups/account-area-cards.html` (orders and addresses as a grid of cards, order and details in cards).

- Signed-in account area designed for review (`docs/design/storefront-mockups/account-area.html`): orders, one order, details and password, addresses. Third pass: title and tabs on one line, one slim row per order and address, order and details each fit one screen, new address replaces the list while open.

## 2026-12-09 — Sign-in, sign-up and password screens

- Storefront screens to the account mockup: sign in (`/account`), create account, forgot password, new password and email confirmation (`/account/register`, `/account/forgot-password`, `/account/reset-password`, `/account/verify-email`), English and Arabic. They reach the API only through an allowlisted route (`/api/v1/customer/auth/*`).

## 2026-12-08 — Order tracking

- Guest order tracking at `/track` (order number and email), linked from the footer and the thank-you page. `track` is a reserved category address.
- Request limits count the visitor the storefront names (believed only with the proxy secret). The live storefront needs `CLIENT_IP_HEADER`.

## 2026-12-08 — Thank-you page

- Thank-you page to the mockup, at `/orders/thank-you`, after an order is placed.
- Order tracking mockup added for review (`docs/design/storefront-mockups/track.html`).

## 2026-12-08 — Checkout with cash on delivery

- Checkout page to the mockup: five steps, delivery day and time picker, order summary, cash on delivery, order confirmation.
- Local development only: test delivery zones, times, fees, hours, stock and cash on delivery (`apps/api/scripts/dev-test-delivery.sql`).

## 2026-12-08 — Cart page and mini cart

- Cart page to the mockup: quantities, remove with undo, gift code, totals from the API, small gifts row; the header opens a mini cart.
- The product list API takes `ids`.

## 2026-12-08 — Product page and add to cart

- Product page to the mockup: photos with side zoom, sizes, card message, quantity, add-ons window, related products, sticky add button on phones.
- Card "+" and "N options" buttons add to the cart; the header shows the number of items.
- Add-on items in the product API carry their `id`. Requests the website passes on for a visitor's browser stay under the request limit.

## 2026-12-08 — Shop pages no longer fail under load

- Fixed: each public product request held two database connections at once, so many requests together timed out.

## 2026-12-08 — Website page reads no longer hit the request limit

- The API's per-address limit (300 a minute) skips reads made by the website server with the proxy secret. Everything else, including sign-in, is limited as before.

## 2026-12-08 — Shorter website addresses

- Addresses no longer carry the country; English has no prefix, Arabic is under `/ar`, and a category is `/birthday`. Sitemaps, canonical links, the product feed and automatic redirects follow.

## 2026-12-08 — Shop, category, collection and search pages

- New pages with the mockup's side filters, phone filter sheet, chips, sorting, load more and picture tile. Filters live in the address.
- The product list API takes `within=a,b` to narrow a category or search by further categories.
- Fixed: the home tab "Under AED 200" was not filtering by price.
- A burst of API requests now waits up to 10 seconds for a database connection.

## 2026-12-08 — Website rebuilt to the version 2 design: header, home, footer

- Header, menus, city picker, home page, footer and product card follow the version 2 mockups, using their stylesheets.
- The product list API also returns up to four photos and the number of sizes; new `GET /delivery/same-day` gives today's order cut-off from the delivery slots.
- The API log no longer records the storefront's proxy secret.

## 2026-12-08 — Matilda Flower website: foundation and home page

- Header, home page and footer match the approved mockup (branch bar, mega menus with photos and colours, delivery finder, feature banners, shop by flower, newsletter, footer columns).
- The storefront status page is replaced by the shop at `/{country}/{language}`: Matilda Flower theme and logo, English and Arabic, header with menu panels, phone menu, footer and home page.
- Category tree lines in the admin.

## 2026-12-08 — Same look across the other admin pages

- Filter dropdowns and date fields are one compact control with the label inside; the audit log uses the date-range button.
- Messages and reservations are tabbed lists. Settings cards show names only. One date style everywhere.
- Search settings, tracking and the page editor use two columns; no framed form inside a framed panel.

## 2026-12-07 — Catalog pages, media library and less page text

- Categories open and close as a tree; collections show their products; attributes show and add values. Product counts, select boxes and bulk actions on these lists.
- Media library: several pictures at once (or drop them on the page), search, views, sort, and where each picture is used.
- Admin pages no longer carry introduction paragraphs or panel descriptions, and use narrower side padding (`docs/design/admin-mockups/catalog-library.html`).

## 2026-12-07 — Order origin, new filters and dropdowns

- Orders record how a website shopper arrived (migration `order_origin`, additive). Shown as the last column of the orders list, as a filter, on the order page and on Home.
- Several choices per order filter, a date-range calendar, and dropdown lists in the admin's style (Chrome and Edge).
- Code checks and all 44 browser tests pass. Database tests have not been run to completion on these changes.

## 2026-12-07 — Admin matched to the approved designs

- Product list and product page, store switcher, sidebar, Settings, Home, orders list, order page and empty tables follow the static designs. Advanced product settings open in popups.
- Popups open in the centre (`docs/design/admin-mockups/popups.html`); server problems and refused changes show a small popup. Settings has icon cards and search.
- API: product list filters, thumbnails and counts; order list views, counts, sort and phone search; Home comparison with last week; photos on order lines and best sellers.
- Not built (no backend): import, export, duplicate, storefront preview, notifications, order tags.
- Verification: code checks, builds and admin unit tests passed. The full browser tests and database tests have not been re-run since these changes.

## 2026-12-07 — Product filters for the storefront

- Admin rebuild step A.2 (shell): dark top bar with one brand/market/branch switcher, Ctrl K search over orders, products and customers, eight-section sidebar, Settings hub (`/settings`), phone menu. The collapse-sidebar button is gone (not in the approved design) and the mockup's "Sales channels" link is not built (there is no storefront to open yet). 22 unit and 41 browser tests pass.
- 2026-12-07: Admin rebuild steps A.3 to A.9: Home with real figures (new read-only overview API), order list views with delivery time and area, two-column order page, product list views and price table, one-panel lists, Settings breadcrumb, stacked phone rows for orders, production and deliveries, accessibility test over every screen. Known limits in [ADMIN-REBUILD-PLAN](ADMIN-REBUILD-PLAN.md) section 9. Awaiting the owner's final review.
- 2026-12-07: Admin rebuild step A.1: new design foundations and shared components for the admin (docs/ADMIN-REBUILD-PLAN.md).

- 2026-12-07: WooCommerce product import (`apps/api/src/cli/import-woocommerce.ts`). Loaded into the development database only: 74 flower products (54 published, 20 draft) with stem-count variations and prices; balloons and cards as add-ons. Cakes were left out at the owner's request. Photos added with `import-woocommerce-images.ts`.

- The public product list filters by attribute values (such as colour or stem count) and price range; `GET /catalog/filters` lists what can be chosen.

## 2026-12-07 — Phase 7 approved; storefront design mockups

- The owner approved Phase 7.
- Added design-only storefront mockups for Matilda Flower (`docs/design/storefront-mockups/refined.html`), using the logo and photos from matildaflower.com.

## 2026-12-05 — Phase 7 fixes found in a second review

- Abandoned-cart reminders: carts in another language, or followed by an order, no longer keep other customers waiting.
- Publishing changes to a page keeps its take-down date; the editor shows the date and can remove it.
- A campaign message, a purchase event or a product feed that fails no longer stops the others. A purchase event that cannot be prepared now counts its attempts.

## 2026-12-04 — Fix: addresses of untranslated catalog items

- In a language without its own translation, products, categories, collections and tags now answer at the English address the lists show, instead of "not found".

## 2026-12-04 — Phase 7 steps 7.11 to 7.13: admin screens and hardening

- Admin screens for content, search, tracking and campaigns; new TipTap rich text editor.
- Campaign names and subjects must be a single line.
- Shared admin table and page header no longer cause sideways scrolling or squeezed buttons on phones.
- Phase 7 isolation tests and browser tests.

## 2026-12-04 — Phase 7 steps 7.8 to 7.10: sitemaps and feed, tracking and consent, campaigns

- Sitemaps, robots rules and a Google product feed.
- Tracking settings with encrypted keys, consent records and server-side purchase events.
- Email campaigns, abandoned-cart reminders and unsubscribe. The storefront may now send `X-Consent-Visitor`.

## 2026-12-04 — Phase 7 step 7.7: redirects and missing addresses

- Redirect manager API, automatic 301 redirects on address changes, public redirect lookup and a missing-address log with daily cleanup.

## 2026-12-04 — Phase 7 step 7.6: SEO metadata

- SEO settings, per item overrides, content checks and a public metadata route with canonical, hreflang and structured data.

## 2026-12-04 — Phase 7 step 7.5: public content API

- Public read routes for homepage, pages, blog, menus and banners, cached per brand, market and language.
- Fix: a page whose draft had moved to one market could be replaced or taken down by staff of that market only, although the live version served every market.

## 2026-12-04 — Phase 7 step 7.4: homepage, banners and menus

- Homepages, landing pages and all section types with reference checks; admin APIs for banners and menus.

## 2026-12-04 — Phase 7 step 7.3: pages and blog

- Admin API for pages, blog posts and categories with drafts, publishing, scheduling, revisions and restore; allow-listed rich text; new dependency `sanitize-html`; the test configuration compiles its ES module parser.

## 2026-12-04 — Phase 7 step 7.2: content, SEO and marketing schema

- Schema approved; migration `content_seo_marketing` (22 tables) applied; blog posts added to content kinds; contracts for redirects, feeds, server events and suppressions; 49 database tests.

## 2026-12-04 — Phase 7 step 7.2: schema draft

- [PHASE-7-SCHEMA-DRAFT.md](PHASE-7-SCHEMA-DRAFT.md) written for review; no migration yet.

## 2026-12-04 — Phase 7 step 7.1: foundations

- Phase 7 plan approved; 5 permission keys; content and marketing contracts; module skeletons and fixtures.

## 2026-12-04 — Phase 6 approved by the owner

## 2026-12-04 — Phase 6: remaining admin screens

- Manual order screen, repricing drawer, documents list and menu entry; `order-forms.e2e.ts`.

## 2026-12-01 — Phase 6 step 6.13: hardening

- Order row locked on every order write action (fixes double cancel and double branch assignment); hardening spec; `cross-spawn` override; docs.

## 2026-12-01 — Phase 6 step 6.12: admin screens

- Orders list and detail rebuilt; new Production, Deliveries, Refunds, Messages screens and customer profile; menu entries; `order-management.e2e.ts`.

## 2026-12-01 — Phase 6 step 6.5: repricing amendments

- `OrderRepricingService` and `POST /admin/brands/:brandId/orders/:orderId/reprice` (unpaid orders only); `repriceOrderSchema`.

## 2026-12-01 — Phase 6 step 6.9: documents

- `DocumentsService` (numbered, hashed invoice, receipt and credit note; automatic issue inside payment and refund transactions), `/admin/brands/:brandId/documents/*`, `/customer/orders/:orderId/documents/*`, printable page renderer.

## 2026-12-01 — Phase 6 step 6.11: customers

- `CustomersService` and `/admin/brands/:brandId/customers/*`; `CustomerOrdersService` with `/customer/orders`, `/orders/lookup`; customer inbox and preference routes; `orderVisibility` now fails closed when no grant matches.

## 2026-12-01 — Phase 6 step 6.10: notifications

- `NotificationsService` (outbox `publish`, `dispatch`, retention), email and in-app channel adapters, `/admin/brands/:brandId/notifications/{log,templates,templates/preview}`; events published from payments, cancellation, production, delivery, pickup and refunds; the commerce sweep sends and cleans up; schemas `notificationTemplateSchema`, `notificationPreviewSchema`.

## 2026-12-01 — Phase 6 step 6.8: refunds

- `RefundsService` and `/admin/brands/:brandId/refunds/*`, `POST .../orders/:orderId/refunds`; request, approve (second approver above threshold), reject, process; schema `refundProcessSchema`.

## 2026-11-30 — Phase 6 step 6.7: delivery management

- `DeliveryBoardService` and `/admin/brands/:brandId/delivery/{board,mine}`; `POST .../orders/:orderId/delivery-return` and `.../pickup`; production gate before departure; schema `pickupUpdateSchema`.

## 2026-11-30 — Phase 6 step 6.6: production

- `ProductionService` and `/admin/brands/:brandId/production/*` (board, focused task view, status, assign, plan); tasks planned after payment confirmation, branch assignment and by the commerce sweep; request schemas `productionStatusUpdateSchema`, `productionAssignSchema`.

## 2026-11-30 — Phase 6 step 6.5 (part): cancel and amend

- `POST .../orders/:orderId/cancel` and `.../amend`; `ReservationsService.reverseSale`; shared `giveBackPromotionUsage`; request schemas `amendOrderSchema`.

## 2026-11-30 — Phase 6 step 6.4: manual orders

- `POST admin/brands/:brandId/orders/manual`; quote engine overrides (delivery fee, extra discount) for staff; order writer stores source and creator; request schemas in `packages/validation/src/orders.ts`.

## 2026-11-30 — Phase 6 step 6.3: order management API

- Staff order routes: notes, timeline, hold and resume, branch assignment, rider assignment and delivery updates; order list and detail now limited to the grant's market or branch and extended with source, branch, fulfillment and delivery-date filters. New shared request schemas in `packages/validation/src/orders.ts`. 18 new database tests.

## 2026-11-30 — Phase 6 step 6.2: order management schema

- Migration `order_management` (approved as recommended): 13 tables with forced row-level security (order revisions, notes, timeline, policy, production tasks, delivery assignments, refunds, documents with gap-free numbering, notification templates and outbox, preferences, customer notes), new `customer_order` columns, line and promotion revisions, the controlled amendment path through the order freeze, state machines enforced by triggers, refund cap and approver rules. 57 new database tests.

## 2026-11-30 — Phase 6 step 6.1: foundations

- Eight new permission keys and role template updates; shared order-management contracts in `packages/validation/src/orders.ts`; empty production, refunds, documents, notifications and staff-customers modules; test fixtures.

## 2026-11-30 — Phase 6 plan

- New `docs/PHASE-6-PLAN.md` (order and production management); Phase 5 recorded as approved in the roadmap and `CLAUDE.md`.

## 2026-11-30 — Phase 5 step 5.13: hardening

- New tests for double payment, receipt and callback races, HTTP isolation of the checkout payment route and staff routes, and secret-free audit rows. Dependency audit clean. No production code changes were needed.

## 2026-11-30 — Phase 5 step 5.12: admin screens

- New read-only staff orders API (`GET /admin/brands/:brandId/orders`, `.../:orderId`) and admin screens for Orders (with recording a payment received outside the gateway), Promotions with coupon codes, and Payment settings. Playwright spec `e2e/commerce.e2e.ts`.

## 2026-11-30 — Phase 5 step 5.11: payment verification, expiry and abandoned carts

- New `POST /checkout/orders/:orderId/payment/online`, `OnlinePaymentsService` (verified, idempotent callbacks that confirm the order; failed-payment retry; late-money flagged for review) and `PaymentSweepsService` with the `commerce-sweep` job (expired attempts, unpaid-order cancellation with usage given back, abandoned carts).
- `PaymentProviderPort.reference` reads our attempt reference from a callback; `CartService.markAbandoned`.

## 2026-11-30 — Phase 5 step 5.9: payment framework

- New payments module: `PaymentProviderPort` and registry, versioned encrypted payment configuration with a masked staff API (`/admin/brands/:brandId/payment-configs`), cash on delivery (`POST /checkout/orders/:orderId/payment/cod`) and manual payments recorded by staff (`POST /admin/brands/:brandId/orders/:orderId/payments/manual`), with the order's hold confirmed when it becomes a sale.
- `CartService.convertedCartId` proves an order belongs to the visitor.

## 2026-11-30 — Phase 5 step 5.8: order creation

- New `POST /api/v1/checkout/orders`: idempotent order placement from a fresh quote, hold check, atomic promotion and coupon usage claims, brand order numbers, frozen line and promotion snapshots, cart conversion. New validation schema `placeOrderSchema`.
- `CartService.checkoutSnapshot` also returns the delivery hints saved at checkout start.

## 2026-11-28 — Phase 5 step 5.7: checkout

- New `POST /api/v1/checkout/start`, `POST /api/v1/checkout/extend` and `DELETE /api/v1/checkout`: validate the delivery date and slot against availability, quote the delivery fee, hold stock and the slot at the slot's branch through the reservation service. New validation schema `checkoutStartSchema`.
- `AvailabilityService.stockNeeds` exposes the stock a cart needs (bundles expanded). The cart service gains `checkoutSnapshot` and `saveCheckoutHints`.
- Fix: the quote's delivery fee now resolves the zone through the area's parents, as availability does.

## 2026-11-28 — Phase 5 step 5.6: delivery fee, tax and signed quote

- Migration `market_tax`: `market.tax_rate_bps` and `market.tax_inclusive`; the market create and update API accepts `taxRateBps` and `taxInclusive`.
- Quotes now include the delivery fee (zone charge, minimum order, free-over, free-delivery promotion), per-line and delivery tax, `delivery` and `tax` blocks. The cart view adds `quote.delivery`, `quote.tax`, `quote.expiresAt` and an HMAC `quote.signature`.
- New env `QUOTE_SIGNING_SECRET` (min 32 characters; required in staging and production).

## 2026-11-28 — Phase 5 step 5.5: promotions and coupons

- New promotion engine and evaluator; quotes now include discounts, free gifts and a free-delivery flag. Staff API for promotions and coupons under `/api/v1/admin/brands/:brandId/promotions`; shoppers apply and remove a coupon with `PUT` and `DELETE /api/v1/cart/coupon`.
- Cart view gains `quote.promotions` (applied offers, coupon outcome, free delivery). `QuoteService` takes the customer and coupon code and applies promotions unless `skipPromotions` is set.

## 2026-11-28 — Phase 5 step 5.4: cart API

- New routes under `/api/v1/cart` (read, add, change, remove, capture contact) for guests (secret cookie, hash stored) and signed-in customers (one open cart per brand), with same-brand origin and customer CSRF checks. Every read re-prices through the pricing engine; unbuyable lines stay visible with issues. Guest cart merges into the customer cart at sign-in.
- `QuoteService.quote` prices what it can and lists the rest; the engine no longer zeroes the whole cart when one line fails (`price` still throws for checkout). Customer sessions now return the customer id. New request contracts `addCartLineSchema`, `updateCartLineSchema`, `cartContactSchema`.

## 2026-11-28 — Phase 5 step 5.3: pricing engine

- New `pricing` module: pure `priceCart` engine plus `QuoteService` that loads catalog data under row-level security and returns snapshot-ready quote lines and totals, or 422 `CART_INVALID` with per-line errors. Covers sale windows, variations, option and add-on deltas, conditional option rules, bundles and quantity limits. No routes yet; the cart (5.4) and checkout (5.7) call it.
- Shared contract change: `bundleChoices` entries are `{ bundleItemId, variationId? }`; `quoteLineSchema` gained `cartLineId`, `addonItemId`, `name`, `sku`, `options` and `bundleItems`. 22 unit and 18 database tests.

## 2026-11-27 — Phase 5 step 5.2: commerce schema implemented

- Owner approved the schema draft as recommended. Migration `commerce` adds 21 brand-keyed tables (carts, orders, payments, promotions, saved addresses) with row-level security, state machines, frozen order snapshots, append-only history, encrypted versioned payment config and atomic coupon use and order numbers.
- `bundle_item` gained `UNIQUE (id, brand_id)`. New `commerce-schema.int-spec.ts` (101 tests). No API yet.

## 2026-11-27 — Phase 5 step 5.2: schema draft for review

- New [PHASE-5-SCHEMA-DRAFT.md](PHASE-5-SCHEMA-DRAFT.md): 22 tables, enums matching the shared contracts, row-level security, immutable order snapshots, payment config versioning and seven owner questions. Docs only; no migration yet.

## 2026-11-27 — Phase 5 step 5.1: commerce foundations

- Plan approved by the owner ("Approve, start 5.1").
- New permission `payments.view`; Finance Manager template gets it.
- New shared contracts and state machines in `packages/validation/src/commerce.ts` with tests; money helpers use whole minor units only.
- Skeleton modules for carts, promotions, checkout, orders and payments (no routes); test-only cart fixtures.

## 2026-11-27 — Phase 4 approved; Phase 5 plan drafted

- The owner approved Phase 4 after reviewing the screens ("Approve Phase 4, start Phase 5").
- New [PHASE-5-PLAN.md](PHASE-5-PLAN.md): scope, domain model, steps 5.1 to 5.13, decisions D5-01 to D5-18, owner inputs needed (CCAvenue test credentials, tax, cash on delivery, promotions) and risks. No Phase 5 code yet; step 5.1 waits for the owner to approve the plan.

## 2026-11-27 — Admin screens: usability pass after the owner's first look

- The owner found the Phase 4 screens hard to understand and unaligned. Fixes: a new "Delivery setup" checklist page (what to do first, what is still missing); opening hours as day switches with time pickers; date and time pickers instead of typed text; side-by-side fields now line up; sections are boxed with a plain-language description; plainer names (Methods and fees, Branch assignment, "preferences" instead of "rules").
- Bug found while looking: the local database's built-in roles lacked the Phase 4 `branches.calendar` permission, so opening hours could not be edited. Re-running `node --env-file=.env dist/cli/seed.js` (the bootstrap seed) syncs them; the test database was already correct.
- The E2E launcher now forces `DEV_SKIP_MFA=false`. 22 Playwright tests pass.

## 2026-11-27 — Phase 4, steps 4.9 to 4.13 (transfers, availability, assignment, admin screens, hardening)

- The owner said they have not tested anything yet and will check everything once I finish, so earlier "approved" step labels now read "built; not yet reviewed by the owner" and the rest of Phase 4 was built without further per-step stops.
- 4.9 transfers between branches (discrepancy notes); 4.10 availability service with three public reads (`/delivery/areas`, `/delivery/availability`, `/delivery/stock-status`); 4.11 assignment rules, preview and audited override.
- 4.12 admin screens: Stock, Transfers, Reservations, Zones, Methods and charges, Slots, Restrictions, Branch calendar, Assignment and tester, with their menus.
- 4.13 hardening: route coverage and cross-brand matrix for all inventory and delivery routes; dependency audit; docs. Decisions D4-17 to D4-19 recorded.
- No new dependency and no migration after 4.2.

## 2026-11-27 — Phase 4, step 4.8 (reservations)

- Owner approved step 4.7 ("Approve, start 4.8").
- New `ReservationsService` and `ReservationExpiryJob` in the inventory module; two staff routes under `/admin/brands/:brandId/inventory/reservations`. Documented in API.md and INVENTORY.md.
- Tests: 27 new integration tests (one uses Redis). No new dependency, no migration.

## 2026-11-27 — Phase 4, step 4.7 (stock levels and ledger API)

- Owner approved step 4.6 ("Approve, start 4.7").
- New routes `/admin/brands/:brandId/inventory/...` (settings, stock rows, movements, count). Documented in API.md.
- `BrandScopedAccess` gained `assertReaches` and `recordFor` (moved from `DeliveryAccess`); the inventory module has its own `InventoryAccess`.
- Tests: 17 new integration tests. No new dependency, no migration.

## 2026-11-27 — Phase 4, step 4.6 (restrictions API)

- Owner approved step 4.5 ("Approve, start 4.6").
- New routes `/admin/brands/:brandId/delivery/restrictions`. Documented in API.md.
- Tests: 8 new integration tests. No new dependency, no migration.

## 2026-11-27 — Phase 4, step 4.5 (slots API)

- Owner approved step 4.4 ("Approve, start 4.5").
- New routes `/admin/brands/:brandId/delivery/slots` (CRUD). Documented in API.md.
- Time helpers (`toTime`, `fromTime`) moved to `delivery-common`.
- Tests: 8 new integration tests. No new dependency, no migration.

## 2026-11-27 — Phase 4, step 4.4 (calendar, methods and charges API)

- Owner approved step 4.3 ("Approve, start 4.4").
- New routes under `/admin/brands/:brandId/delivery`: `branches/:branchId/hours`, `closures`, `methods`, `charges`. Documented in API.md.
- `BrandScopedAccess.runAt` checks a permission over a market or branch scope (so branch managers keep only their own branch's calendar); `DeliveryAccess.recordFor` writes audit rows with market and branch.
- Tests: 16 new integration tests (opening hours, closures, methods, charges, route probes). No new dependency, no migration.

## 2026-11-26 — Phase 4, step 4.3 (locations and zones API)

- Owner approved step 4.2 ("Approve, start 4.3").
- New routes: `/admin/delivery/areas` (shared location tree, platform-only writes) and `/admin/brands/:brandId/delivery/zones` (zones, translations, coverage, serving branches). Documented in API.md.
- `BrandScopedAccess` extracted to `modules/admin/brand-access.ts`; `CatalogAccess` and the new `DeliveryAccess` extend it (no behavior change for the catalog).
- Tests: 16 new integration tests. No new dependency, no migration.

## 2026-11-26 — Phase 4, step 4.2 (schema)

- Owner approved step 4.1 ("Approve, start 4.2"; 4.1 committed as `7e40f0c`) and then the schema draft ("Approve as recommended").
- Migration `inventory_delivery`: 23 tables, 9 enums, `btree_gist`, checks, triggers, exclusion constraint and row-level security; applied to development and test databases.
- Reference seed adds the seven UAE emirates with English and Arabic names.
- Tests: 81 new database tests (integration total 489); delivery test fixtures gained `cutoffDaysBefore`.
- No new dependency; no API or screen yet.

## 2026-11-26 — Phase 4, step 4.1 (foundations)

- Owner approved the Phase 4 plan ("Approve, start 4.1").
- Added permission `branches.calendar`; `delivery.manage` is now sensitive (step-up).
- Shared inventory and delivery contracts in `@matilda/validation` with tests.
- Added `bullmq` and the jobs module (Redis optional at start-up); empty inventory and delivery modules; test-only delivery fixtures.
- Tests: validation 19, API unit 137, integration 408 (jobs spec needs Redis). No schema change.

## 2026-11-26 — Phase 4 plan drafted

- Owner approved Phase 3 ("Approve Phase 3, start Phase 4"); Phase 3 marked complete.
- Added `docs/PHASE-4-PLAN.md` (draft): scope, domain model, services, permissions, API, screens, steps 4.1 to 4.13, decisions D4-01 to D4-16, open questions and risks. No code or schema change.

## 2026-11-26 — Phase 3, step 3.12 (hardening)

- Owner approved step 3.11 ("Approve, start 3.12").
- New tests: `catalog-hardening.int-spec.ts` (route table coverage and cross-brand HTTP matrix, 7) and `catalog-performance.int-spec.ts` (5,000 products, 2). Integration total 405.
- Fix: the public product list now pages in the database for featured and newest orders instead of loading every product; response shape unchanged.
- Dependency audit: nothing in production; 5 moderate advisories in developer tooling only. No schema change, no new dependency.

## 2026-11-26 — Phase 3, step 3.11 (admin catalog screens)

- Owner approved step 3.10 ("Approve, start 3.11").
- New admin screens: Products (list, new, tabbed editor), Categories, Collections, Tags, Attributes, Media library, with a Catalog navigation group. The HTTP client now accepts file uploads.
- Playwright `catalog.e2e.ts` added (brand needed, create tag and draft product, Catalog Manager brand lock and cross-brand 403, Branch Manager sees no catalog menu).
- No schema change, no new dependency. Admin E2E 14 of 14; integration 396; unit 132 (API) and 19 (admin).

## 2026-11-26 — Phase 3, step 3.10 (public catalog read API)

- Owner approved step 3.9 ("Approve, start 3.10"); the Phase 3 work through 3.9 was committed and pushed first (`3616974`).
- New public routes `GET /api/v1/catalog/categories`, `/collections`, `/products`, `/products/:slug`, resolved from the request host with the existing tenant guard.
- Visibility: published, inside the publish window, sold in the market and priced there. No internal fields. Language from the market's list with English fallback.
- Responses are cacheable for 30 seconds; the in-process cache key includes brand, market and language.
- No schema change and no new dependency. Tests: `public-catalog.int-spec.ts` (9) and `public-catalog.cache.spec.ts` (5); integration total 396.

## 2026-11-26 — Phase 3, step 3.9 (media)

- Owner approved step 3.8 ("Approve, start 3.9").
- Admin API: media library (`/media` upload, list, get, alt text, delete), product gallery (`/products/:id/media`) and variation image; public variant delivery at `/api/v1/media/:brandId/:assetId/:kind`. Audited as `media.upload`, `media.alt.set`, `media.delete`, `product.media.set`, `variation.media.set`.
- Uploads are validated by content, limited in size and pixels, stripped of metadata and re-encoded; WebP variants are generated with `sharp` (approved in D3-10). Storage sits behind an adapter (local disk now). New settings `MEDIA_STORAGE`, `MEDIA_LOCAL_DIR`, `MEDIA_MAX_UPLOAD_BYTES`; the local folder is git-ignored.
- New dependencies in the API: `sharp` 0.35.5 and `@types/multer` (dev).
- No schema change. Tests: `media.int-spec.ts` (15); integration total 387.

## 2026-11-26 — Phase 3, step 3.8 (add-ons and bundles)

- Owner approved step 3.7 ("Approve, start 3.8").
- Admin API `GET/PUT /products/:id/addons` and `GET/PUT /products/:id/bundle`; audited as `product.addons.set` and `product.bundle.set`.
- Rules: required groups need a minimum of one; selection limits within the item count; inline add-ons have a key, English label and per-market price; product add-ons use the add-on product's own price (D3-08); a variable add-on or component needs its variation; no self add-ons, no bundle add-ons, no nested bundles; one component entry per product and variation; a bundle needs a component to publish.
- No schema change. Tests: `addons.int-spec.ts` (11); integration total 372.

## 2026-11-26 — Phase 3, step 3.7 (customization options)

- Owner approved step 3.6 ("Approve, start 3.7").
- Admin API `GET/PUT /products/:id/options`: option groups, choices, translations, per-market extra charges and conditional visibility rules, matched by key so ids stay stable. Audited as `product.options.set`.
- Rules: shape per option type, English labels, selection limits within the choice count, no rule loops, prices in whole non-negative minor units for markets and currencies of the brand, price changes need `pricing.edit`.
- No schema change. Tests: `options.int-spec.ts` (11); integration total 361.

## 2026-11-26 — Phase 3, step 3.6 (market pricing)

- Owner approved step 3.5 ("Approve, start 3.6").
- Admin API under `/products/:id`: list, replace and delete prices, and a read-only price preview at any moment. Reading needs `products.view`, changing prices `pricing.edit`; audited as `price.set` and `price.delete`.
- Rules: integer minor units only; sale below regular; sale dates need a sale price; currency must belong to the market; one price per market, currency and item; variable products priced per variation. Publishing needs a price for every sellable item in every market.
- `@matilda/validation`: `effectivePrice` (shared base price rule). No schema change.
- Tests: `pricing.int-spec.ts` (11) plus the publish tests updated; integration total 350.

## 2026-11-26 — Phase 3, step 3.5 (variations)

- Owner approved step 3.4 ("Approve, start 3.5").
- Admin API under `/products/:id`: product attributes with chosen values and variation-driving flags, variation list, generate, manual create, single and bulk edit, soft delete. Permissions `products.view` and `products.edit` over the brand; every change audited.
- Rules: variable products only; at most 100 variations; one value per driving attribute; fixed combination; SKU unique per brand across products and variations; in-use attributes and values are protected; publishing a variable product needs an active variation.
- No schema change. Tests: `variations.int-spec.ts` (17); integration total 339.

## 2026-11-26 — Phase 3, step 3.4 (products)

- Owner approved step 3.3 ("Approve, start 3.4").
- Admin API under `/api/v1/admin/brands/:brandId/catalog/products`: list, create (draft), get, edit, delete (soft), translations, taxonomy links, availability (markets and branches), publish, unpublish, archive. Permissions `products.view`, `.create`, `.edit`, `.delete`, `.publish` over the brand; every change audited.
- Rules: English required; SKU unique per brand and shared with variations, not allowed on variable products; slug history on change and delete; publishing needs an English name and a market; scheduling needs `products.publish`; visibility derived from status and schedule; bundle components cannot be deleted.
- No schema change. Tests: `products.int-spec.ts` (16); integration total 322.

## 2026-11-26 — Phase 3, step 3.3 (taxonomy and attributes)

- Owner approved step 3.2 ("Approve, start 3.3").
- Admin API under `/api/v1/admin/brands/:brandId/catalog/`: `categories`, `collections`, `tags` (list with search and status, create, get, update, translations per language, soft delete) and `attributes` (with values and translations). Permissions `products.view` (read) and `taxonomy.manage` (write), checked over the brand; all changes audited.
- Rules: English required; slug from the name when omitted, unique per brand and language, redirect history kept for categories and collections; category tree at most 4 levels with no cycles; categories with subcategories or products, and attributes or values used by products, cannot be deleted or re-keyed; colours only on colour attributes.
- Migration `attribute_key_unique`: partial unique indexes on live attribute keys. Prisma relation names on catalog models made readable (names only, no database change).
- `@matilda/validation`: `slugify`. Tests: `taxonomy.int-spec.ts` (29); integration total 306.

## 2026-11-26 — Phase 3, step 3.2 (catalog schema migration)

- Owner approved the schema draft (all nine questions as recommended).
- Migration `catalog_engine`: 40 catalog tables with brand composite foreign keys, forced row-level security, check constraints, partial unique indexes, 9 integrity triggers (SKU sharing, variation limit, bundle and add-on shape, price targets, branch and brand, category tree) and a trigram search index; `pg_trgm` enabled.
- Tests: `catalog-schema.int-spec.ts` (104 tests); integration total 277.

## 2026-11-25 — Phase 3, step 3.2 (schema draft)

- Added `docs/PHASE-3-SCHEMA-DRAFT.md` for owner review: catalog tables, constraints, row-level security, indexes, tests and nine questions. No migration or code change.

## 2026-11-25 — Phase 3, step 3.1 (foundations)

- Owner approved the Phase 3 plan.
- Added permission `taxonomy.manage` (Catalog Manager default); permission catalog now has 53 keys.
- `@matilda/validation`: catalog contracts, money helpers and the variation generator (8 tests); package now builds with `rewriteRelativeImportExtensions`.
- API: empty `CatalogModule`, test-only product fixtures and their spec.

## 2026-11-25 — Phase 3 started (plan only)

- Added `docs/PHASE-3-PLAN.md` (draft): scope, domain model, permissions, API, admin screens, steps 3.1 to 3.12 with owner gates, decisions D3-01 to D3-15. No code written.

## 2026-11-25 — Phase 2, step 2.11 (hardening and verification)

- Security: `effect` pinned to 3.22.5 (fixes GHSA-7589-6fvf-x4pw); `pnpm audit --prod` is clean.
- Added `apps/api/scripts/load-smoke.mjs` (local load smoke for login and authorization paths).
- Verified migrations and the three seed tiers on a clean database (idempotent); no secrets in the repository; response headers checked.
- Admin: page content now uses the full width (removed fixed maximum widths); scope switchers have a chevron.
- Owner approved step 2.10 and then Phase 2 as a whole.

## 2026-11-25 — Phase 2, step 2.10 (switchers and management screens)

- Admin: brand → market → branch switchers (validated by the API through `X-Admin-Brand`), and the screens for brands and domains, markets, branches, employees and assignments, roles and permissions, audit log and customers; all navigation items now built and permission-filtered.
- Tests: Playwright introduced (D2-20) with 9 end-to-end tests on the test database; admin unit tests for the scope model.
- Fixed: inviting an employee now opens the new employee's page.
- Owner approved step 2.9 ("approve").

## 2026-11-25 — Phase 2, step 2.9 (admin design and app shell)

- Owner approved the admin design brief with the final direction (neutral, Inter, 4 to 6px radii, collapsible sidebar, dark-mode and RTL ready); see D2-21 and `docs/design/admin-brief.html`.
- Admin app: sign-in, two-factor verify/enrol, recovery codes, accept invite, forgot/reset password, account security, shell and navigation model, step-up dialog, same-origin API proxy, CSRF handling.
- API: `POST /api/v1/admin/auth/csrf` re-issues the session CSRF token after a page reload (Origin-checked, cookie required).
- Dependencies (admin): `@tanstack/react-query`, `react-hook-form`, `@hookform/resolvers`, `lucide-react`, `@fontsource-variable/inter`, `axe-core` (dev).
- Tests: 14 admin unit tests (HTTP client retry rules, safe redirects, navigation filtering); one new integration test for the CSRF route (173 integration tests in total).

## 2026-11-25 — Phase 2, step 2.8 (customer authentication)

### Added
- Migration `customer_auth`: `customer`, `customer_session`, `customer_token` with row-level security, per-brand unique email and composite brand keys.
- `modules/customer-auth`: register, verify email, login/logout, forgot/reset/change password, profile, deletion request; `CustomerSessionGuard`.
- `GET /admin/customers` and `/admin/customers/:id` (read-only support view).

### Changed
- `passwordProblems` accepts a minimum length (customers: 10, staff: 12); `AuthAttemptService` is exported for the customer realm.

### Notes
- Anonymization after a deletion request is deferred (needs retention rules from the owner).

## 2026-11-25 — Phase 2, step 2.7 (admin management APIs)

### Added
- `modules/admin`: REST endpoints for brands and domains, markets, branches (and market links), staff, assignments, roles, the permission catalog, audit-log query and `/admin/me/context` (see PROGRESS for rules).
- `AuthorizationService.dbScopeForAny`, `AssignmentService.assertGrantable`.

### Changed
- `PermissionsGuard` loads the actor's grants for staff-only routes too.
- Input validation for brand slug, market code and branch code now mirrors the database check constraints.

### Notes
- Customers read-only endpoint waits for the customer tables (step 2.8).

## 2026-11-25 — Phase 2, step 2.6 (staff authentication)

### Added
- Migration `staff_auth`: staff password hash, MFA state, `staff_mfa_totp`, `staff_recovery_code`, `staff_session`, `staff_token` (invite/reset), `auth_attempt`; an ACTIVE account must have a password (check constraint).
- `modules/staff-auth`: login, mandatory TOTP enrollment/verification, recovery codes, step-up, logout/logout-all, password change/forgot/reset, invite acceptance, `GET /admin/me` and `/admin/auth/session`.
- Super Admin bootstrap CLI `db:create-super-admin` (one-time invitation link, no default credentials, audited).
- Env: `PASSWORD_PEPPER` (required in staging/production), `ADMIN_BASE_URL`. Dependencies: argon2, otplib, qrcode, cookie-parser, @nestjs/throttler.

### Changed
- `PermissionsGuard` authenticates the staff session cookie, checks Origin and CSRF on mutations, and enforces step-up for sensitive permissions; added `@AuthenticatedStaff()`.
- Jest configs share `jest.shared.cjs` so the ESM-only otplib dependencies run under Jest.

### Notes
- Review gate: stop for owner review before step 2.7. See PROGRESS for known issues.

## 2026-11-25 — Phase 2, step 2.5 (audit logging)

### Added
- Migrations `audit_log` and `audit_log_paging_indexes`: `audit_log` with no foreign keys, append-only for everyone (runtime role lacks UPDATE/DELETE/TRUNCATE; triggers block row changes and TRUNCATE even for the owner; forced row-level security has INSERT-anything and brand-scoped SELECT policies, so brand-less rows are platform-only).
- `AuditService`: `record(tx, …)` writes inside the caller's transaction (rolls back with the change), `recordStandalone` for denials (never throws), `query` with filters and keyset paging, scoped by `dbScopeFor(grants, 'audit.view')`. Redaction masks secrets by key name and email addresses, and bounds size.
- `access.denied` rows: from `PermissionsGuard` for sensitive permissions and from a global interceptor for denials raised inside protected handlers.
- Role create/update/delete/clone and assignment grant/revoke now write audit rows; `RoleService`/`AssignmentService` take the acting staff id.
- Request context now carries client IP and user agent.

### Notes
- No HTTP endpoint exposes the audit log yet (admin APIs, step 2.7). Retention is indefinite for now (D2-18).
- Test databases can only be emptied through the owner-only `resetAuditLog` test helper.

## 2026-11-25 — Phase 2, step 2.4 (permissions and authorization)

### Added
- Migration `access_control`: `staff_user` (core columns; credentials/MFA/sessions in 2.6), `permission`, `role`, `role_permission`, `staff_role_assignment`. DB rules: lowercase unique email, unique custom role names, system roles and permissions read-only for `matilda_app` (trigger and grants), assignment brand/market/branch consistency trigger.
- Typed permission catalog and the 12 system role templates (`modules/iam/permissions`); `syncAccessControl` (owner role; also run by the seed CLI).
- `AuthorizationService`, scope algebra (null = any), global fail-closed `PermissionsGuard`, `@RequirePermission` / `@PublicRoute`, `RoleService` (custom roles, clone, escalation checks), `AssignmentService` (scope and escalation checks, last-Super-Admin protection with an advisory lock).
- Tests: permission x scope matrix, no-role-name-in-code check, every-route-declares-access check.

### Notes
- Step-up enforcement for sensitive keys and audit rows for grants/role changes arrive with 2.6 and 2.5; the guard currently reads the staff actor from the request context, which authentication (2.6) will fill.
- Staff tables have no row-level security (staff are global, D2-06); access is controlled by permissions and scope in the services.

## 2026-11-25 — Phase 2, step 2.3 (tenant resolution)

### Added
- `GET /api/v1/storefront/context`: public brand config (brand, current market, ACTIVE markets, currencies, languages, theme key, alias redirect target) resolved from the request host only; unknown hosts and inactive brands return 404 `TENANT_NOT_FOUND`; responses are `no-store`.
- `TenantResolver` (in-process cache: 60 s hits, 10 s misses; `invalidateHost/Brand/All` to be called by domain management in step 2.7), `TenantGuard`, trusted-host handling (`X-Forwarded-Host` honoured only with `X-Matilda-Proxy-Secret` = `TRUSTED_PROXY_SECRET`), per-brand CORS from `brand_domain`, shared `StorefrontContext` types.

### Notes
- The cache is per API instance; a shared (Redis) cache or pub/sub invalidation is needed before running several instances.
- Local testing: `*.localhost` hosts resolve to loopback, e.g. `curl http://flower.localhost:4000/api/v1/storefront/context` after `db:seed dev`.

## 2026-11-25 — Phase 2, step 2.2 (tenancy schema)

### Added
- Prisma models and first migration `tenancy`: currency, language, country, brand, market, market_currency, market_language, brand_domain, branch, branch_market; check constraints, partial unique indexes, immutable brand slug, composite foreign keys (domain→market same brand, branch↔market same country).
- Row-level security (FORCE) on all tenancy tables, `app_brand_ids()`/`app_is_platform()`, SECURITY DEFINER `resolve_brand_domain(host)`; reference data read-only for `matilda_app`.
- `withScope()` scoped data-access helper; seed CLI (`pnpm --filter @matilda/api db:seed [reference|bootstrap|dev]`); `db:deploy`; tenancy integration tests (29 DB tests in total) with migrations applied by Jest global setup.

### Notes
- Deviations from the approved draft are listed at the top of PHASE-2-SCHEMA-DRAFT.md.

## 2026-11-25 — Phase 2, step 2.1 (foundations)

### Added
- Owner-approved Phase 2 plan (`docs/PHASE-2-PLAN.md`) and decisions D2-01 to D2-20 recorded in DECISIONS.md.
- Local PostgreSQL least-privilege roles (`matilda_owner`, `matilda_app`) and `matilda_test` database via `infrastructure/postgres/bootstrap.{sql,mjs}`; `pnpm db:bootstrap`, `pnpm test:int`, `pnpm check:full`.
- API: request context (`nestjs-cls`), `EncryptionService` (AES-256-GCM, key ring), token/cookie/CSRF utilities, `MailPort` + console adapter, UUIDv7 helper, permission-key type; env additions (`MIGRATION_DATABASE_URL`, `TEST_*`, `APP_ENCRYPTION_KEYS`, `APP_ENCRYPTION_ACTIVE_KEY`, `TRUSTED_PROXY_SECRET`).
- DB integration tests (role privileges; RLS spike with Prisma 7: GO).
- `docs/PHASE-2-SCHEMA-DRAFT.md`: tenancy DDL draft awaiting owner review.

### Changed
- The API now connects as `matilda_app` (no DDL, no RLS bypass); Prisma CLI uses `MIGRATION_DATABASE_URL`. Developers must re-run `pnpm docker:up` (or `pnpm db:bootstrap`) and refresh `apps/api/.env` from `.env.example`.

## 2026-11-25 — Phase 1: Project Foundation

### Added
- pnpm monorepo, Git repo (uncommitted), shared TypeScript presets, ESLint 9 + Prettier, root scripts (`pnpm check`).
- `apps/api` (NestJS 11): versioned `/api/v1`, health and readiness endpoints, Swagger at `/api/docs`, Zod-validated env, Pino logging with request ids, standard error filter, Zod validation pipe, Helmet, CORS allow-list, lazy Prisma service.
- Prisma 7 configuration (no models, no migrations).
- `apps/storefront` (3000) and `apps/admin` (3001): Next.js 16 + Tailwind 4 status pages calling the API.
- Packages: `@matilda/config`, `types`, `validation`, `api-client`, `ui` (empty), `commerce` (empty).
- `.env.example` files, `docker-compose.yml` (local Postgres, optional Redis), root `README.md`.
- Initial tests (API unit + HTTP, packages, frontends).

### Docker database (later same day)
- Docker PostgreSQL 17 with persistent named volume on host port 5434 (5433 was occupied by a native PostgreSQL 18), root `.env.example`, `pnpm docker:up|down|logs|redis:up` scripts, `DATABASE_URL` configured; Prisma connectivity and volume persistence verified; readiness returns 200.

### Decisions
- D-014 to D-020 recorded in DECISIONS.md (NestJS 11, Prisma 7.10.1, TypeScript 5.9, compiled shared packages, API conventions, test tooling, local DB).

### Notes
- Database connectivity not verified (see PROGRESS.md). Existing websites were not touched.

## 2026-11-25 — Phase 0 documentation

### Added
- `CLAUDE.md` project entry point.
- Complete documentation set in `docs/` (32 files): README, PROJECT-OVERVIEW, REQUIREMENTS, TECH-STACK, ARCHITECTURE, FOLDER-STRUCTURE, DATABASE, API, MULTI-STORE, ROLES-AND-PERMISSIONS, CUSTOMER-AUTH, PRODUCT-ENGINE, INVENTORY, CART-AND-CHECKOUT, PAYMENTS, DELIVERY, ORDER-MANAGEMENT, MULTILINGUAL, ADMIN-PANEL, SEO, CMS-AND-MARKETING, NOTIFICATIONS, DESIGN-SYSTEM, SECURITY, PERFORMANCE, TESTING, DEPLOYMENT, FEATURE-PARITY, ROADMAP, PROGRESS, DECISIONS, CHANGELOG.

### Cake audit (later same day)
- Added "Observed on the Cake site" section and design findings to FEATURE-PARITY.md from a public read-only audit; updated PROGRESS.md.

### Changed
- Brand name corrected to "Matilda Flower" (singular) everywhere (DECISIONS D-013).
- Domains corrected per owner: Matilda Flower → `matildaflower.com`; Cookies by Matilda → `cookiesbymatilda.com` (see DECISIONS D-002).

### Notes
- No application code, dependencies, schema, migrations, or infrastructure were created. Existing websites were not modified.
