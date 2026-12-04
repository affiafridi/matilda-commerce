# Phase 6 Plan: Order and Production Management

**Status: COMPLETE, approved by the owner on 2026-12-04. Plan APPROVED on 2026-11-30 ("Approve, start 6.1"); steps 6.1 and 6.2 are done (the schema [PHASE-6-SCHEMA-DRAFT.md](PHASE-6-SCHEMA-DRAFT.md) was approved as recommended and migrated).** Phase 5 was approved by the owner on 2026-11-30 ("Approve Phase 5, start Phase 6").

Labels: **[Approved]** is from the owner's master prompt; **[Proposed]** needs review; **[Open]** is unresolved.

## 1. Scope [Approved]

From the roadmap: order management, manual orders, production workflows, customers, delivery management, invoices, refunds, notifications ([ORDER-MANAGEMENT](ORDER-MANAGEMENT.md), [PAYMENTS](PAYMENTS.md), [NOTIFICATIONS](NOTIFICATIONS.md), [DELIVERY](DELIVERY.md), [ROLES-AND-PERMISSIONS](ROLES-AND-PERMISSIONS.md)).

Non-negotiable rules that apply to every step: every staff API checks permission **and** data scope (brand, market, branch) itself; order, payment, production and fulfillment changes follow controlled state machines with a timeline entry and an audit row; prices, discounts, tax, delivery fees and stock are recalculated by the backend (also for manual orders); money is integer minor units; orders keep their snapshots; refunds use the configuration of the original payment; no secret or raw card data in logs or the frontend.

### Out of scope (later phases)

CMS, banners, SEO and marketing campaigns (Phase 7); storefront screens including customer order tracking pages and the account area (Phase 8; Phase 6 provides the APIs); finance reports and reconciliation (Phase 9); the CCAvenue provider and its refund call (step 5.10, waiting for the owner's test credentials; refunds for card payments are recorded and approved in Phase 6 but sent to the gateway only when 5.10 exists); marketing messages and abandoned-cart recovery (Phase 7, they need consent handling); rider mobile apps (later).

## 2. What already exists and is reused

The order, payment, fulfillment and payment-attempt state machines (shared contract plus database triggers); order snapshots and the append-only status history; `orders.view` list and detail (Phase 5, read-only); manual receipts (`orders.edit`); the payment framework and versioned configuration; the reservation service (hold, confirm, release); the delivery availability and branch assignment services with the zone, slot and capacity data; promotions and the pricing engine; the audit log; BullMQ jobs; the admin shell and screens kit.

## 3. Domain model [Proposed]

| Group | Change | Notes |
|---|---|---|
| Orders | add `source` (WEBSITE, WHATSAPP, PHONE, WALK_IN, MANUAL, EXTERNAL), `created_by_staff_id`, `internal_note` entries, `production_status`, `assigned_production_user_id`, `cancel_reason`, `payment_due_minor` | Source is recorded on every order (D6-02). Existing orders default to WEBSITE. |
| Order edits | `order_amendment` (order, staff, reason, before and after summary, price effect), and the line and address snapshots stay frozen: an edit writes a new revision, never an UPDATE | Keeps the history guarantee of Phase 5 (D6-04). |
| Production | `production_task` per order line (order, line, branch, status, assignee, due at, notes, started and finished times), `production_status_history` | Production state machine: queued, assigned, in_preparation, ready, (quality_check), rework (D6-05). |
| Delivery | `delivery_assignment` (order, rider or driver, assigned by, status, proof of delivery note and time, failure reason), `delivery_attempt` | Fulfillment machine from Phase 5 stays the authority (D6-07). Riders are staff users with a restricted role. |
| Refunds | `refund` (payment, order, amount, reason, status REQUESTED, APPROVED, REJECTED, PROCESSING, COMPLETED, FAILED, requested by, approved by, provider reference, original config version) | `refunds.create` and `refunds.approve` are separate permissions, and the requester cannot approve their own refund (D6-08). |
| Documents | `order_document` (order, kind INVOICE, RECEIPT, CREDIT_NOTE, number, issued at, totals snapshot, language, content hash), per-brand and market number sequences | Numbers are unique, sequential per brand and market and year (D6-10). |
| Notifications | `notification_template` (brand, market, language, event, channel, subject, body, version), `notification_job` (event, recipient, channel, status, attempts, provider reference), `notification_preference` per customer | Event, rule, channel, template pipeline from [NOTIFICATIONS](NOTIFICATIONS.md) (D6-12). |
| Customers | staff-side customer list and profile (read), notes, order history, marketing consent shown read-only, merge is out of scope | No new customer authentication here. |

All tables carry `brand_id` with composite keys and forced row-level security, as in earlier phases. Branch-scoped staff see only the orders of their branches (D6-03).

## 4. Services [Proposed]

- **Order management service:** list with filters (status, payment, production, fulfillment, source, branch, market, date range, delivery date, search), saved views, bulk actions (assign branch, assign production, export), activity timeline, internal notes, and controlled transitions with permission checks per transition.
- **Manual orders:** one flow for WhatsApp, phone and walk-in orders that reuses the cart, pricing, availability, hold and order-writer code, so a manual order passes the same delivery and stock checks. Overrides (custom price, extra discount, delivery fee waiver, restriction override) need explicit permissions, a mandatory reason, and an audit row (D6-03).
- **Order editing:** allowed only before production starts (D6-04); recalculates through the pricing engine, adjusts holds, records an amendment, and produces an amount due or credit. After production starts, only notes, delivery details and cancellation or refund are possible.
- **Cancellation:** rules by status and production stage; releases holds, gives back coupon use, and moves paid money to a refund request (D6-06).
- **Production service:** creates tasks when an order is confirmed, assigns and tracks them, and exposes a **focused production view** (assigned orders, item, options, message text, reference images, deadline and slot, notes; no prices, no customer contact data beyond the recipient name and delivery time).
- **Delivery management service:** assignment of riders, out for delivery, delivered, failed delivery, returned, with reasons and a time stamp; pickup orders use pickup ready and picked up.
- **Refund service:** request, approve, process and record; calls the original payment provider through the provider port when it supports refunds (COD and manual refunds are recorded for the finance team with a reference).
- **Document service:** invoice, receipt and credit note numbering, a snapshot of totals and tax, and a PDF produced from a template per brand, market and language (D6-11).
- **Notification service:** event publisher inside the order, payment, production, delivery and refund transactions (outbox pattern), template resolution, consent and preference checks, one BullMQ job per channel, provider adapters with retries and a log. Channels in this phase: email and in-app; WhatsApp and SMS adapters follow when providers are chosen (D6-12).

## 5. Permissions [Proposed]

Existing: `orders.view`, `orders.create`, `orders.edit`, `orders.cancel`, `refunds.create`, `refunds.approve`. New in step 6.1: `orders.assign`, `orders.override_price` (sensitive), `orders.export`, `production.assign`, `documents.view`, `documents.issue`, `notifications.view` and `customers.notes`; `production.view`, `production.update`, `delivery.assign`, `delivery.update`, `notifications.manage` (templates) and `customers.view` already existed. Until you name a role, only the Super Admin holds `orders.override_price`. Role templates are updated for the Order Coordinator, Branch Manager, Production Staff, Delivery Manager, Customer Support and Finance Manager as in [ROLES-AND-PERMISSIONS](ROLES-AND-PERMISSIONS.md). Sensitive permissions require step-up. Role names are never used for authorization.

## 6. API [Proposed]

Admin REST under `/api/v1/admin/brands/:brandId/orders` (list, detail, create manual, amend, cancel, notes, assign, transitions, export), `.../production/tasks`, `.../delivery/assignments`, `.../refunds`, `.../documents`, `.../notification-templates`, `.../customers`. Customer REST: `/api/v1/orders` (the signed-in customer's orders and a guest order lookup by order number and email proof) for the Phase 8 storefront.

## 7. Admin screens [Proposed]

Orders list (filters, saved views, bulk actions, export) and a full order page (timeline, notes, payment, production, delivery, documents, refunds); a manual order screen; a production board and a focused production view; delivery assignment and a driver list; refunds queue with approval; documents; notification templates with preview; customers list and profile. Same plain-language, aligned style as the Phase 4 and 5 screens.

## 8. Steps and gates

| Step | Work | Gate |
|---|---|---|
| 6.1 | Foundations: permissions and role templates, shared contracts (production, refund, document, notification states), module skeletons, fixtures | **Done**: 8 new permission keys, role templates updated, `packages/validation/src/orders.ts` (production, delivery assignment, refund and notification machines, sources, documents, request shapes), empty modules for production, refunds, documents, notifications and staff customers, test fixtures |
| 6.2 | **Schema draft** (order extensions, amendments, production, delivery assignments, refunds, documents, notifications) with the row-level security plan, then migration after approval | **Owner reviews DDL**: draft written ([PHASE-6-SCHEMA-DRAFT.md](PHASE-6-SCHEMA-DRAFT.md), 13 new tables), awaiting review |
| 6.3 | Order management API: filters, detail, notes, timeline, assignment, controlled transitions, branch scope | **Done**: filters, scoped detail, notes, timeline, hold and resume, branch and rider assignment, delivery updates |
| 6.4 | Manual orders with the shared pricing, availability and holds, source tracking, permissioned overrides | **Done**: same pricing, availability and holds, source tracking, fee and discount overrides with reason; restriction overrides not offered |
| 6.5 | Order editing, amendments and cancellation rules | **Done** (owner chose "unpaid orders only" for repricing, 2026-12-01): cancellation, detail amendments, and repricing of orders waiting for payment (lines, day, slot). Paid and cash-on-delivery orders are changed by cancelling or refunding |
| 6.6 | Production tasks, production board API, focused production view API | **Done** |
| 6.7 | Delivery management: assignments, attempts, failure and return handling, pickup | **Done** |
| 6.8 | Refunds: request, approval separation, processing through the provider port, COD and manual refunds | **Done** |
| 6.9 | Documents: numbering, invoice, receipt, credit note, PDF | **Done with standard defaults** (owner, 2026-12-01: "go with standard things, later we will see"); printable HTML instead of PDF, seller tax number and address pending |
| 6.10 | Notifications: event outbox, templates, email and in-app adapters, preferences, log | **Done** |
| 6.11 | Staff customer list and profile, customer order API for the storefront | **Done** |
| 6.12 | Admin screens and Playwright E2E | **Done, approved 2026-12-04** (orders list and detail with all actions, production board, deliveries board, refunds, messages, customer profile; E2E in `order-management.e2e.ts`). Added 2026-12-04: manual order screen, repricing drawer and documents list (E2E in `order-forms.e2e.ts`). Not in the forms: add-ons, bundle choices, file uploads, choosing an existing customer |
| 6.13 | Hardening: isolation matrix (including branch scope and production view redaction), concurrency (double cancel, double refund, double assignment), route coverage, security review, dependency audit, docs | **Done, approved 2026-12-04.** Found and fixed two races (double cancel, double branch assignment) by locking the order row on every write action; route review found no unguarded route; production audit clean |

Every step ends green on `pnpm check` and the database suites, updates the docs (`PROGRESS`, `CHANGELOG`, `DECISIONS`, `API`, `DATABASE`, `TESTING`, `ROADMAP`, `ORDER-MANAGEMENT`) and does not start the next step or phase without your approval, unless you tell me to build several steps before you review.

## 9. Decisions needing your approval

| ID | Decision | Recommendation | Impact if different |
|---|---|---|---|
| D6-01 | Separate production dimension | Production status is its own state machine per order line (queued, assigned, in_preparation, ready, quality_check optional, rework), and the order becomes `in_progress` when the first task starts and ready for fulfillment when all are ready | One mixed status hides what the kitchen is doing |
| D6-02 | Order source | Recorded on every order and shown in filters and reports: website, WhatsApp, phone, walk-in, manual, external | Reports cannot split channels |
| D6-03 | Manual orders and overrides | Same pricing, availability and holds as the website; a price, discount, delivery fee or restriction override needs its own permission (`orders.override_price` is sensitive), a reason and an audit row | Free overrides allow silent discounts |
| D6-04 | Editing rule | An order can be edited until its first production task starts; the edit is a recorded amendment that reprices through the engine, never a silent change; afterwards only notes, delivery details, cancellation and refund | Editing during preparation causes waste and disputes |
| D6-05 | Production tasks | One task per order line (bundles produce one task per component that needs preparation) at the fulfilling branch, with a due time from the slot minus the prep time | Order-level tasks cannot split a mixed order |
| D6-06 | Cancellation | Free before production starts; after it starts, only with `orders.cancel` and a reason, and any cancellation fee is a manual finance decision in this phase; stock and the slot are released and coupon use is given back | Automatic fees need rules you have not yet defined |
| D6-07 | Delivery tracking | Riders are staff users with a restricted role and see only their assignments; proof of delivery is a timestamped note and optional photo upload in this phase | A separate rider app is a later project |
| D6-08 | Refunds | `refunds.create` requests, `refunds.approve` approves, and nobody approves their own request; amounts above a configurable threshold need a second approver; the refund uses the original payment's configuration version | Self-approved refunds are a fraud risk |
| D6-09 | Partial and advance payments | Already supported by manual receipts; this phase adds an amount-due view, a balance reminder and the rule that production may start only when the configured minimum is paid (COD and fully paid orders always qualify) | Cakes made without payment become losses |
| D6-10 | Document numbers | Sequential per brand, market and year, never reused, with credit notes numbered apart; numbers are issued by the database in the issuing transaction | Gaps and duplicates fail tax review |
| D6-11 | PDF generation | Server-side HTML to PDF with a headless browser or a PDF library, chosen in step 6.9 after you confirm the UAE invoice fields; a new dependency needs your approval first | An unapproved dependency breaks the stack rule |
| D6-12 | Notifications | Outbox written in the same transaction as the change, a worker sends through channel adapters, with templates per brand, market and language; email and in-app in this phase; WhatsApp Business and SMS wait for your provider choice; transactional only (marketing needs consent and is Phase 7) | Sending inside the request loses messages on failure |
| D6-13 | Customer order API | The storefront reads a customer's own orders and a guest looks up an order by number plus the email used; both brand-scoped and rate limited | Open order lookup leaks personal data |
| D6-14 | Staff customer view | Customer list and profile with order history; personal data access is logged; no merge or deletion in this phase | Merge and erasure need a privacy design |
| D6-15 | Branch scope for orders | Branch-scoped staff see only orders fulfilled at their branches; unassigned orders are visible to market or brand level staff only | Branch staff seeing all orders breaks isolation |
| D6-16 | Order edits after payment | If an edit raises the total, an amount due is created; if it lowers it, a refund request is created for approval; nothing moves money automatically | Automatic refunds on edit are risky |

## 10. Information I need from you (does not block drafting)

1. **UAE invoices:** whether a tax invoice is required for every order, the legal name, address and tax registration number for each brand, and the wording and layout you want.
2. **Refunds:** the approval threshold for a second approver, and whether COD refunds are paid in cash, by transfer or by store credit.
3. **Cancellation:** whether any cancellation fee applies for made-to-order cakes, and from which production stage.
4. **Production:** who works in production per brand and branch, the steps a cake goes through (for example baking, decorating, quality check), and whether reference images are uploaded by customers.
5. **Delivery:** own riders or a courier, and whether proof of delivery needs a photo or a signature.
6. **Notifications:** email provider choice, the sender addresses per brand, and the WhatsApp Business and SMS providers when you decide.
7. **Order numbers:** whether the prefix per brand and the starting number are right, or what you prefer.
8. Still outstanding from earlier phases: CCAvenue test credentials (step 5.10), UAE VAT rate confirmation, real branches, delivery rules, cutoffs and cake lead times.

## 11. Risks

| Risk | Mitigation |
|---|---|
| Edits or cancellation race with payment or production | Row locks on the order, state machine checks in the database, concurrency tests in 6.13 |
| Production staff see prices or customer data | A separate response shape for the production view with a redaction test |
| Double refund | Unique refund key per approval and a database check that refunds never exceed the amount paid |
| Missed or duplicate notifications | Outbox with idempotency keys, retries and a delivery log |
| Invoice numbers with gaps | Numbers issued by the database inside the issuing transaction, with a gap test |
| Card refunds blocked on the gateway | Refund requests and approval work now; the gateway call plugs into step 5.10's provider when credentials exist |
