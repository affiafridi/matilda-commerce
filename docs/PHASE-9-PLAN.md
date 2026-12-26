# Phase 9 Plan: Finance and Operational Reporting

**Status: COMPLETE, approved by the owner on 2026-12-26.** Plan approved on 2026-12-18 ("Approve, start 9.1"), with D9-01 to D9-12 as recommended. Owner direction 2026-12-18: card payment (step 8.8) and real email sending (step 8.11) move to later; the remaining Phase 8 items wait on the owner's review, test order and data. Testing of the latest Phase 8 changes is postponed until Docker and disk space are fixed.

Labels: **[Approved]** is from the owner's master prompt; **[Proposed]** needs review; **[Open]** is unresolved.

## 1. Scope [Approved]

From the roadmap: transactions, reconciliation, financial reports, operational dashboards, advanced analytics, exports ([ROADMAP](ROADMAP.md), [ADMIN-PANEL](ADMIN-PANEL.md) Finance group, [PAYMENTS](PAYMENTS.md) reporting, [ROLES-AND-PERMISSIONS](ROLES-AND-PERMISSIONS.md) Finance Manager).

Rules that apply to every step: every staff API checks permission **and** data scope (brand, market, branch) itself; money is integer minor units and never converted between currencies; finance records are append-only (corrections are new entries, never edits); reports never trust totals sent by a browser; exports are permission-checked, audited and never cached across people.

### Out of scope (later)

- Card payment settlement import from CCAvenue: waits for step 8.8. The ledger is designed so card payments and their settlements slot in without changes.
- Expenses, purchasing and supplier bills; payroll.
- Accounting software connection (Xero, Zoho Books, QuickBooks): later, once your accountant picks one. Phase 9 gives them clean CSV exports.
- Loyalty, gift cards (already deferred, D7-11).

## 2. What already exists and is reused

- **Orders** keep their money as they were sold: subtotal, discount, delivery fee, tax, total, currency, source (website, WhatsApp, phone, walk-in), where the customer came from, branch, market, delivery date.
- **Payments**: one payment per order with paid and refunded totals; every receipt (cash, card machine, bank transfer, other) is a recorded attempt with its reference and who took it.
- **Refunds** with approval, second approval and the original payment's settings.
- **Documents**: invoices, receipts and credit notes with their own numbers and frozen totals.
- **Deliveries**: each rider trip with its attempt number, times and failure reason; the delivery board already knows which trips carry cash to collect.
- The audit log, background jobs, the Home overview API, market time zones, and the permissions `finance.view`, `finance.export`, `orders.export` and `payments.view` (created earlier, not yet used by any screen).

## 3. Gaps found while preparing this plan

| Gap | Effect today | Fixed in |
|---|---|---|
| Cash on delivery stops at the rider | The rider collects cash, but nothing records it reaching the branch; a coordinator must press Record a payment on every order by hand | 9.4 |
| No single money record | Payments, refunds and documents sit in separate tables, so every report would have to stitch them together and could double count | 9.3 |
| No day closing | Nobody can say "Al Quoz took AED X in cash and Y by card machine on Tuesday, and it was counted" | 9.5 |
| `orders.export` and `finance.export` exist but nothing exports | Staff copy figures by hand | 9.9 |
| Home shows today only | No weekly or monthly view, no comparisons by branch or channel | 9.6 to 9.8 |

## 4. Domain model [Proposed]

| Group | Change | Notes |
|---|---|---|
| Money record (ledger) | `finance_entry`: one row per money movement (receipt, refund, cash difference, correction), with brand, market, branch, currency, method, amount, business day, and a link to the order, payment, refund or handover | Written in the same database transaction as the payment or refund; a unique key per source event makes it impossible to count twice (D9-01) |
| Cash collection | `cash_collection`: what the rider was due to collect on a trip and what they say they collected | Filled when the rider marks the trip delivered (D9-05) |
| Cash handover | `cash_handover` with its collections: rider to branch, expected amount, counted amount, difference, who counted, status (open, counted, approved) | Differences need approval (D9-05) |
| Day close | `branch_day_close`: one per branch and business day, with totals by payment method, counted cash, notes, who closed it | After closing, that day changes only through correction entries (D9-06) |
| Report speed | `daily_sales_summary`: totals per brand, market, branch, day, currency and channel | Rebuilt by a job; today is always live (D9-08) |
| Exports | `export_job`: what was asked for, filters, status, file, expiry, who asked | Files kept 24 hours (D9-07) |

All tables carry `brand_id` with composite keys and forced row-level security, like every earlier phase. Existing payments and refunds are copied into the ledger once (backfill), with a check that the ledger matches the payment totals.

## 5. Reports [Proposed]

Each report filters by period, brand, market and branch (within the person's scope) and shows totals per currency.

**Money (needs `finance.view`)**

1. **Sales summary:** orders, gross sales, discounts, delivery fees, tax, net sales, refunds, by day, week or month, with the same period last year or last month beside it.
2. **Money received:** by payment method (cash, card machine, bank transfer, website card later) and by branch.
3. **Outstanding:** orders waiting for payment, cash still to collect, part paid, and cash held by riders not yet handed over.
4. **Refunds:** requested, approved, completed, rejected, with reasons and who approved.
5. **Tax:** tax on invoices less tax on credit notes per period, ready for your VAT return. It is a report, not a filing tool (D9-11).
6. **Cash and day close:** each branch's days, counted against expected, differences and who approved them.

**Operations (needs `reports.view`)**

7. **Deliveries:** on time (delivered inside the slot), late, failed with reasons, by branch, area and rider.
8. **Riders:** trips, failed trips, average time out, cash held.
9. **Orders:** by status and branch, cancellations with reasons, orders by hour and weekday (busy times), delivery slots used against capacity.
10. **Production:** waiting and preparation times, once products have preparation times.

**Sales analytics (needs `reports.view`)**

11. **Products:** best sellers by quantity and money, including sizes and extras; categories and collections.
12. **Customers:** new against returning, repeat rate, top customers (names only with `customers.view`).
13. **Channels and marketing:** orders and sales by how they were taken (website, WhatsApp, phone, walk-in) and where customers came from; coupon and promotion use with the discount they cost.
14. **Average order value** and items per order, by channel and branch.

**Dashboards:** Home gains a period picker (today, this week, this month) and links into the reports above.

## 6. Permissions [Proposed]

Existing: `finance.view`, `finance.export`, `orders.export`, `payments.view`, `refunds.approve`. New in step 9.1:

- `reports.view`: operations and sales reports (no money received or tax).
- `finance.cash`: count a rider's handover and close a branch day.
- `finance.reconcile` (sensitive, step-up): approve cash differences and reopen a closed day.

`finance.export` and `orders.export` become sensitive (step-up). Role templates: Finance Manager gets all finance permissions; Branch Manager gets `finance.cash` and `reports.view` for their branches; Operations Manager gets `reports.view`. Role names are never used for authorization.

## 7. API [Proposed]

Admin REST under `/api/v1/admin/brands/:brandId/`: `finance/entries`, `finance/cash/collections`, `finance/cash/handovers`, `finance/day-close`, `reports/*` (one route per report above), `exports`. A combined view across brands for people whose grants cover every brand, assembled by the server and never adding different currencies together (D9-04). **Built** 2026-12-18 as `GET /api/v1/admin/reports/:report`, shown in the admin when "All brands" is chosen in the top bar.

## 8. Admin screens [Proposed]

A **Finance** section in the sidebar: Transactions (the ledger, searchable), Cash on delivery (cash with riders, handovers to count), Day close, Refunds and Documents (moved here from Orders and kept there as links). **Built** 2026-12-18: Refunds and Documents are under Finance at the same addresses; an order's page still shows its own refunds and documents. A **Reports** section: Sales, Money received, Outstanding, Tax, Deliveries, Riders, Products, Customers, Channels. Rider screen: "Collected AED X" when finishing a cash delivery. Tables first, with simple charts where a trend matters; every report has Export.

Same plain style as the order screens: one line under each title saying what the page is for, and a clear next step where someone must act (for example "3 handovers to count").

## 9. Steps and gates

| Step | Work | Gate |
|---|---|---|
| 9.1 | Foundations: permissions, role templates, shared contracts (ledger entry kinds, report filters, export kinds), module skeletons | **Done** 2026-12-18: `finance.cash` and `finance.reconcile` (sensitive) added, `orders.export` now sensitive; Finance Manager and Branch Manager templates updated; `packages/validation` finance contracts (money methods, ledger kinds, business day, cash handover and day close states, report list with permissions, report filters, exports) with tests; empty `finance` and `reports` API modules |
| 9.2 | **Schema draft** with the row-level security plan, then migration | Schema approved 2026-12-18 ([PHASE-9-SCHEMA-DRAFT.md](PHASE-9-SCHEMA-DRAFT.md)). Prisma models and migration `20261218100000_finance_reporting` written and applied to the development database on 2026-12-21 (all payments match the money record); database tests pass |
| 9.3 | Ledger: written by payments, refunds and corrections; backfill of existing data with a matching check | **Built** 2026-12-18: payments (manual, online, paid after the hold expired) and completed refunds write the money record in the same transaction; ledger list, mismatch check and corrections API; database tests pass (2026-12-21) |
| 9.4 | Cash on delivery: rider confirms the amount collected, cash with riders, handover to the branch, differences | **Built** 2026-12-18: cash entered when finishing a trip (admin "Delivered" asks for it), cash with riders with the branch limit warning, counting, approval by someone else, cancel for a recount, payments recorded on a final count; database tests pass (2026-12-21) |
| 9.5 | Branch day close: totals by method, counted cash, closing and reopening, corrections after closing | **Built** 2026-12-18: preview, close with counted cash and note, reopen with a reason (cancelling entry), close again with a new version; corrections after closing use the 9.3 corrections API; database tests pass (2026-12-21) |
| 9.6 | Money reports API: sales summary, money received, outstanding, refunds, tax | **Built** 2026-12-18: sales summary, money received, outstanding, refunds, tax and cash days, per currency, by day, week or month, compared with the previous period or last year, limited to the person's markets and branches; read live (the daily summary comes in 9.8); database tests pass (2026-12-21) |
| 9.7 | Operations reports API: deliveries, riders, orders, production | **Built** 2026-12-18: deliveries (on time inside the slot, late, failed with reasons, by branch, area and rider), riders (with cash held), orders (status, cancellations, busy weekdays and hours, slots against capacity), production (waiting and preparation times, late and overdue); database tests pass (2026-12-21) |
| 9.8 | Sales analytics API: products, customers, channels and marketing, average order value; daily summary job | **Built** 2026-12-18: products (with sizes, extras, categories, collections), customers (new and returning, repeat, top customers with names only for `customers.view`), channels (source, website origin, promotions and coupons), order value; daily summary rebuilt every 15 minutes, on day close and on request, today read live; database tests pass (2026-12-21) |
| 9.9 | Exports: CSV by background job, step-up, audit, expiry | **Built** 2026-12-18: every report, the money record and the order list as CSV for Excel (UTF-8 with BOM, money in normal units, formulas made harmless); built in the background with the requester's permissions at that moment; customer details only when asked for and allowed (`customers.view`); kept 24 hours for the requester only; asking and downloading audited; database tests pass (2026-12-21) |
| 9.10 | Admin screens: Finance section and the rider's collected-cash step | **Built** 2026-12-18: Finance in the sidebar with Transactions (record, totals by method, mismatches, corrections), Cash from riders (holding, counting, approving differences), Day close, Exports; the rider's "Delivered, cash collected" step was built in 9.4 |
| 9.11 | Admin screens: Reports section and Home period picker, with browser tests | **Built** 2026-12-18: Reports in the sidebar (14 reports, filters, comparison, small trend bars, Export) and Home sales for today, this week or this month; browser tests pass (2026-12-21). **You review the screens** |
| 9.12 | Hardening: scope and isolation matrix, double-count and race tests, midnight and time zone tests, large-data speed check, export privacy, docs | **Built** 2026-12-18: tests for two people counting the same cash or closing the same day at once, money either side of midnight in Dubai, another brand's reports and exports, revoked permissions before a file is built, and an opt-in speed check with 50,000 orders; all pass (2026-12-21; speed figures in [PERFORMANCE.md](PERFORMANCE.md)). **You approve Phase 9 before Phase 10** |

Every step ends green on `pnpm check` and the database suites and updates the docs. As you asked, I build the steps one after another and stop only at the gates.

## 10. Decisions needing your approval

| ID | Decision | Recommendation | Impact if different |
|---|---|---|---|
| D9-01 | Where money figures come from | An append-only ledger written in the same transaction as each payment or refund; reports read the ledger and the frozen order totals, never recalculate prices | Reports drift from what was actually charged or count twice |
| D9-02 | Business day | Midnight to midnight in the market's time zone (Asia/Dubai for the UAE) | A late-night order lands on the wrong day |
| D9-03 | When a sale counts | Two clear views: **Orders taken** by the day the order was confirmed, and **Money received** by the day it was paid; delivery date is a filter | Mixing them makes days not add up |
| D9-04 | Currencies and brands | Never converted; totals per currency; the all-brands view only for people whose grants cover every brand | Misleading mixed totals |
| D9-05 | Cash on delivery | The rider enters what they collected when finishing the trip (pre-filled with the amount due; a different amount needs a reason); the cash counts as "with the rider" until a branch person with `finance.cash` counts the handover; this records the payment, so coordinators stop recording cash order by order; differences need `finance.reconcile` | Cash stays untracked between door and branch |
| D9-06 | Day close | A branch closes each business day; after closing, that day changes only through correction entries; reopening needs `finance.reconcile` and step-up | Past days change silently |
| D9-07 | Exports | CSV in UTF-8 that opens in Excel with Arabic intact; large exports built in the background; link valid 24 hours; every export audited; customer names, phones and addresses only with `customers.view` | Personal data leaking through spreadsheets |
| D9-08 | Report speed | A daily summary table rebuilt every 15 minutes and on day close; today always live | Slow reports as orders grow |
| D9-09 | Expenses, accounting software, CCAvenue settlements | **After launch**; the ledger accepts them later without changes | Several more weeks now |
| D9-10 | Charts | Small charts drawn in our own code, tables first; **no new chart library** | A new dependency to maintain |
| D9-11 | Tax report | Uses the tax recorded on each invoice and credit note; stays at zero until you give the VAT rate; a report for your accountant, not an FTA filing tool | Tax figures that do not match the invoices |
| D9-12 | Rider cash limit | Optional limit per branch on how much cash a rider may hold before handing over; a warning, not a block | Large sums held overnight unnoticed |

## 11. Information I need from you (does not block steps 9.1 to 9.3)

1. **VAT:** the rate, your TRN (tax registration number) and whether shelf prices include VAT. Still outstanding from Phase 6.
2. **Cash today:** who counts riders' cash, when (end of shift, end of day), and whether cash goes to a bank or a safe.
3. **Card machines:** which bank, and whether you want card machine totals matched against the bank's daily report.
4. **Reports you use now:** which WooCommerce or spreadsheet reports staff use daily or monthly, so nothing is lost.
5. **Your accountant:** the export layout they want, and which accounting software they use, if any.
6. **People:** who should get the Finance Manager role.

## 12. Risks

| Risk | Mitigation |
|---|---|
| Money counted twice | Unique key per source event in the ledger; race tests in 9.12 |
| Backfilled ledger does not match the payments | Matching check run after backfill and available as a report |
| Wrong day around midnight | Business day computed in the database from the market time zone; tests at 23:59 and 00:00 |
| Personal data in exports | Columns depend on permission; exports audited and expire |
| Slow reports with years of orders | Daily summary table, indexes reviewed in the schema step, speed check on generated data |
| A branch sees another branch's money | Scope enforced in every query; isolation matrix in 9.12 |
| Docker and disk space problems on the development computer | Steps 9.2 onwards need a working database; 9.1 and design work can continue meanwhile |
