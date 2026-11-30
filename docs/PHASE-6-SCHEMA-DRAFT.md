# Phase 6 Step 6.2: Order Management Schema Draft (approved and implemented)

**Status: APPROVED by the owner on 2026-11-30 ("Approve as recommended") and IMPLEMENTED** as migration `20261130100000_order_management` (schema.prisma updated; 57 database tests in `apps/api/src/modules/orders/order-management-schema.int-spec.ts`). The open questions in section 11 were approved as recommended. Next: step 6.3 (order management API).

Decisions this draft relies on: D6-01 (production as its own dimension), D6-02 (order source), D6-03 (manual orders and overrides), D6-04 (edit rule), D6-05 (production tasks per line), D6-06 (cancellation), D6-07 (delivery assignments), D6-08 (refunds), D6-09 (partial and advance payments), D6-10 (document numbers), D6-12 (notification outbox), D6-14 (staff customer view), D6-15 (branch scope), D6-16 (edits after payment).

## 1. Rules that apply to every table below

Same as Phase 5 ([PHASE-5-SCHEMA-DRAFT.md](PHASE-5-SCHEMA-DRAFT.md) section 1):

1. **Brand column on every row**, composite keys `(id, brand_id)` against cross-brand links. All new tables are brand-keyed; none is global.
2. **Forced row-level security**, the same single policy per table: `USING (brand_id = ANY (app_brand_ids()) OR app_is_platform())` and the same `WITH CHECK`. Market and branch scope are checked by the API on top (as in Phases 4 and 5): a branch-scoped staff member passes the database policy for the brand, and the service filters by their branches (D6-15). Customer-facing reads filter by the signed-in customer or by the guest proof.
3. **Money** is integer minor units with a currency code that is a currency of the market. No floats.
4. **Append-only history**: `order_activity`, `order_note`, `customer_note`, `order_document` and `order_revision` reject `UPDATE` and `DELETE` by trigger and the app role has those privileges revoked, like `order_status_history`.
5. **Status columns** are enums that match the shared contracts built in step 6.1 (`packages/validation/src/orders.ts`); a test compares the lists. Allowed transitions are enforced by triggers as well as by the services.
6. **Time**: instants `timestamptz`, delivery dates `date`, slot times `time` local to the branch. IDs UUIDv7, `snake_case` through `@map`.
7. **Audit**: every staff change (assignment, edit, cancellation, refund decision, document issue, template change) writes an audit row in the same transaction.
8. **Nothing is deleted** from orders, tasks, assignments, refunds, documents or notifications; rows are closed with a status.

## 2. Enums

```prisma
enum OrderSource            { WEBSITE WHATSAPP PHONE WALK_IN MANUAL EXTERNAL }
enum ProductionStatus       { QUEUED ASSIGNED IN_PREPARATION QUALITY_CHECK READY REWORK CANCELLED }
enum DeliveryAssignmentStatus { ASSIGNED OUT_FOR_DELIVERY DELIVERED FAILED CANCELLED }
enum RefundStatus           { REQUESTED APPROVED REJECTED PROCESSING COMPLETED FAILED }
enum DocumentKind           { INVOICE RECEIPT CREDIT_NOTE }
enum NotificationChannel    { EMAIL IN_APP WHATSAPP SMS }
enum NotificationJobStatus  { PENDING SENDING SENT FAILED DEAD }
```

`NotificationEvent` stays text with a check against the shared list, so adding an event never needs a migration.

## 3. Changes to existing tables

### 3.1 `customer_order`

New columns: `source OrderSource default WEBSITE` (existing rows become WEBSITE), `created_by_staff_id uuid null` (set for manual orders), `current_revision int default 1`, `production_started_at timestamptz null`, `production_ready_at timestamptz null`, `cancel_reason text null`, `cancelled_by_staff_id uuid null`.

- `production_started_at` is the edit gate (D6-04): it is set by the first task that leaves QUEUED or ASSIGNED, and an amendment is refused by trigger once it is set. `production_ready_at` is set when every active task is READY.
- `cancel_reason` is required by a check when `status = 'CANCELLED'` and the cancellation came from staff (`cancelled_by_staff_id` set). Customer cancellation before payment keeps it empty.
- The freeze trigger `commerce_freeze_order` is extended: `production_started_at`, `production_ready_at`, `cancel_reason`, `cancelled_by_staff_id` join the open columns, and a **controlled amendment path** is added: when `app.order_amendment_id` is set with `set_config(..., true)` and a matching `order_revision` row exists for this order and `revision = NEW.current_revision`, the columns the amendment may change (contact, recipient, delivery address, delivery selection, slot, branch, the five totals, `tax_inclusive`, gift message and instructions, `current_revision`) are allowed **only if** the new totals equal the revision's `after_totals` and satisfy the existing total check. Everything else stays frozen, and no amendment is possible once `production_started_at` is set or the order is CANCELLED or COMPLETED.
- No new status column: production state lives on the tasks (D6-01, D6-05), and the order status `IN_PROGRESS` is set by the service when the first task starts.

*Deviation from the plan, for your approval:* the plan listed `production_status`, `assigned_production_user_id` and `payment_due_minor` on the order. I propose **not** to store them: the production state is derived from the tasks (so it can never disagree with them), the assignee belongs to each task, and the amount due is `total - paid` from the payment row.

### 3.2 `order_line` and `order_promotion` (revisions, D6-04)

New column `revision int not null default 1` on both. The unique key `(order_id, position)` becomes `(order_id, revision, position)`. An amendment **inserts a complete new set** of lines and promotions with `revision = current_revision + 1` (unchanged lines are copied), so the old revision stays exactly as it was and nothing is updated. The current lines are those where `revision = customer_order.current_revision`. The existing draft-only insert trigger becomes: inserts are allowed while the order is DRAFT, or when the order has an open amendment (`app.order_amendment_id`) and the new rows carry that revision. The existing "subtotal equals the sum of lines" check runs on the current revision.

### 3.3 `order_status_history`

No structural change. Production history goes to `order_activity` (section 4.3), not to this table, so the existing history triggers stay as they are.

### 3.4 `payment`

No change: `refunded_minor` already exists. Refunds update it under a row lock (section 6).

## 4. New tables: orders

### 4.1 `order_revision`

```prisma
model OrderRevision {             // one row per amendment (D6-04, D6-16)
  id; brandId; orderId; revision Int            // the revision the amendment created (2, 3, ...)
  staffId String; reason String
  beforeTotals Json; afterTotals Json           // subtotal, discount, delivery fee, tax, total
  priceEffectMinor Int                          // after.total - before.total; positive means more is due
  overrides Json                                // any price, discount or fee override used, with its reason (D6-03)
  createdAt
  @@unique([orderId, revision])
}
```

Append-only. `price_effect_minor` must equal the difference of the two totals (check). A negative effect does not move money: it creates a refund request in `REQUESTED` status for approval (D6-16); a positive effect becomes the amount due in the payment view.

### 4.2 `order_note`

```prisma
model OrderNote { id; brandId; orderId; staffId; body Text; internal Boolean @default(true); createdAt }
```

Append-only. `internal = false` is shown to the customer in tracking (Phase 8). Body at most 2000 characters.

### 4.3 `order_activity` (the timeline)

```prisma
model OrderActivity {             // one timeline for everything that is not an order status change
  id; brandId; orderId
  kind    String                  // NOTE, REVISION, ASSIGNMENT, PRODUCTION_STATUS, DELIVERY_STATUS, REFUND_STATUS, DOCUMENT, NOTIFICATION
  refType String?; refId String?  // the task, assignment, refund, document or note concerned
  fromStatus String?; toStatus String?
  actorStaffId String?; actorCustomerId String?
  detail Json                     // short, allow-listed summary; no secrets, no card data
  createdAt
  @@index([orderId, createdAt])
}
```

Append-only. Written by the services in the same transaction as the change (not by triggers, because the actor and the reason come from the request). The order page shows `order_status_history` and `order_activity` merged by time.

### 4.4 `order_policy`

```prisma
model OrderPolicy {               // configurable rules per brand, optionally per market (rule 7)
  id; brandId; marketId String?                 // null means the brand default
  productionMinPaidBps Int @default(0)          // share of the total that must be paid before production may start (D6-09); COD and paid orders always qualify
  refundSecondApprovalMinor Int?                // refunds above this need a second approver (D6-08); null means never
  cancelFreeUntil String @default("PRODUCTION_STARTED")   // ORDER_CONFIRMED or PRODUCTION_STARTED, see below
  status ActiveStatus
  @@unique([brandId, marketId])
}
```

`cancel_free_until` is a text column with a check (`ORDER_CONFIRMED` or `PRODUCTION_STARTED`) deciding until when a customer-facing cancellation is free of staff approval (D6-06). Changing a policy writes an audit row. Defaults give today's behaviour: no payment needed before production, no second approver, free until production starts.

## 5. New tables: production and delivery

### 5.1 `production_task`

```prisma
model ProductionTask {            // one per order line that needs preparation (D6-05)
  id; brandId; orderId; orderLineId; lineRevision Int    // the line copy it belongs to
  branchId                                              // the fulfilling branch, same as the order
  status ProductionStatus @default(QUEUED)
  assigneeStaffId String?
  dueAt timestamptz                                     // slot start minus the preparation time
  instructions Text?                                    // copied from the line snapshot: message text, options, notes (no prices)
  startedAt?; readyAt?; createdAt; updatedAt
  @@unique([orderLineId]) where status <> 'CANCELLED'    // one live task per line
  @@index([branchId, status, dueAt])
}
```

A trigger enforces the production machine (D6-01) and keeps the order columns in step: the first move out of QUEUED or ASSIGNED sets `customer_order.production_started_at`, and when all non-cancelled tasks of an order are READY it sets `production_ready_at`. Starting a task needs the order to be CONFIRMED and, when the policy asks for a minimum paid share, a payment that meets it (trigger, D6-09). `instructions` is a copy so the production view never joins to prices.

### 5.2 `delivery_assignment`

```prisma
model DeliveryAssignment {        // one per delivery attempt (replaces a separate attempt table)
  id; brandId; orderId; branchId
  attempt Int                                           // 1, 2, 3 ...
  riderStaffId String
  assignedByStaffId String
  status DeliveryAssignmentStatus @default(ASSIGNED)
  assignedAt; outForDeliveryAt?; finishedAt?
  failureReason String?; proofNote String?; proofMediaId String?   // proof of delivery: a note and an optional photo (D6-07)
  @@unique([orderId, attempt])
  @@unique([orderId]) where status in ('ASSIGNED', 'OUT_FOR_DELIVERY')   // one open assignment per order
  @@index([riderStaffId, status])
}
```

A trigger enforces the delivery machine. A failed delivery needs `failure_reason`; a delivered one needs `finished_at`. The service moves the order's `fulfillment_status` in the same transaction (the order's own machine stays the authority). Photo proof references an existing `media_asset` by composite key. *Deviation from the plan:* the separate `delivery_attempt` table is dropped, because each assignment already is one attempt.

## 6. New tables: refunds and documents

### 6.1 `refund`

```prisma
model Refund {
  id; brandId; orderId; paymentId; currencyCode Char(3)
  amountMinor Int
  status RefundStatus @default(REQUESTED)
  reason Text
  idempotencyKey String                                 // unique per brand, a retried request is one refund
  requestedByStaffId String; requestedAt
  approvedByStaffId String?; secondApprovedByStaffId String?; decidedAt?; rejectionReason String?
  paymentConfigVersion Int                              // the original payment's configuration, copied (rule 8)
  providerReference String?; failureReason String?; completedAt?
  @@unique([brandId, idempotencyKey])
  @@index([paymentId, brandId])
}
```

Checks and triggers:

- `amount_minor > 0`; the approver is never the requester (`approved_by <> requested_by`, and the second approver differs from both).
- **Never more than was paid**: a trigger takes `SELECT ... FOR UPDATE` on the payment row and refuses a refund when `refunded_minor + sum(open refunds) + amount > paid_minor`. Open refunds are those in REQUESTED, APPROVED or PROCESSING; they reserve the amount.
- The refund machine is enforced by trigger (REQUESTED to APPROVED or REJECTED, APPROVED to PROCESSING, PROCESSING to COMPLETED or FAILED, FAILED to PROCESSING).
- When a refund reaches COMPLETED the same trigger adds the amount to `payment.refunded_minor`; the service then moves the payment to PARTIALLY_REFUNDED or REFUNDED through the existing machine.
- `payment_config_version` is copied from the payment and cannot change.

### 6.2 `order_document` and `document_counter`

```prisma
model OrderDocument {             // append-only, never edited; a correction is a credit note
  id; brandId; marketId; orderId; refundId String?
  kind DocumentKind; number String; year Int
  language String; currencyCode Char(3)
  totals Json                     // subtotal, discount, fee, tax, total as issued
  lines Json                      // the line snapshot as issued
  seller Json; buyer Json         // legal name, address and tax number of the brand, and the buyer, as issued
  contentHash String              // SHA-256 of the issued content, so a reprint can be checked
  fileKey String?                // the stored PDF, once generated (D6-11)
  issuedByStaffId String?; issuedAt
  @@unique([brandId, kind, number])
  @@unique([orderId, kind]) where kind in ('INVOICE')    // one invoice per order; receipts and credit notes may repeat
}
model DocumentCounter { brandId; marketId; kind; year; next Int; @@id([brandId, marketId, kind, year]) }
```

Numbers are issued by a database function in the issuing transaction (`UPDATE document_counter SET next = next + 1 ... RETURNING`), formatted `PREFIX-YEAR-000001` with the order prefix of the brand and a different prefix per kind, so they are sequential per brand, market, kind and year and never reused. A rolled-back issue rolls back the counter, so no gaps. Totals in a document must equal the order's current totals at issue time (trigger).

## 7. New tables: notifications and customers

### 7.1 `notification_template`

```prisma
model NotificationTemplate {
  id; brandId; marketId String?; event String; channel NotificationChannel; language String
  version Int; subject String?; body Text                // variables written as {{orderNumber}}, validated against the event's allowed list
  status ActiveStatus; createdByStaffId; createdAt
  @@unique([brandId, marketId, event, channel, language, version])
  @@unique(... ) where status = 'ACTIVE'                 // one active version per brand, market, event, channel, language
}
```

A change is a new version and the previous one is switched off, as with payment settings; sent messages keep the version they used.

### 7.2 `notification_job` (the outbox)

```prisma
model NotificationJob {
  id; brandId; event String; channel NotificationChannel
  orderId String?; customerId String?; recipientStaffId String?
  recipient String?                                      // email address or phone number as used; null for in-app
  templateId String?; templateVersion Int?; language String?
  variables Json                                         // allow-listed values only, never secrets or card data
  status NotificationJobStatus @default(PENDING)
  attempts Int @default(0); nextAttemptAt; lastError String?; providerReference String?
  idempotencyKey String                                  // unique per brand: one message per event, order and channel
  readAt timestamptz?                                    // in-app only
  createdAt; sentAt?
  @@unique([brandId, idempotencyKey])
  @@index([status, nextAttemptAt])
}
```

Written in the same transaction as the business change (outbox, D6-12). The notification-job machine is enforced by trigger. `variables` and `recipient` are cleared by the retention job 180 days after sending (open question 6).

### 7.3 `customer_notification_preference` and `customer_note`

```prisma
model CustomerNotificationPreference { brandId; customerId; channel NotificationChannel; enabled Boolean; updatedAt; @@id([customerId, channel]) }
model CustomerNote { id; brandId; customerId; staffId; body Text; createdAt }       // append-only, internal
```

Transactional messages (order, payment, delivery, refund) are sent to the contact on the order whatever the preference, except the channel the customer switched off; marketing is Phase 7 and needs consent. Reading a customer profile writes an audit row (D6-14).

## 8. Row-level security (all new tables)

All 13 new tables (`order_revision`, `order_note`, `order_activity`, `order_policy`, `production_task`, `delivery_assignment`, `refund`, `order_document`, `document_counter`, `notification_template`, `notification_job`, `customer_notification_preference` and `customer_note`) get `ENABLE` and `FORCE ROW LEVEL SECURITY` with the single brand policy above. The application role gets `SELECT, INSERT` on the append-only tables, and `SELECT, INSERT, UPDATE` on the others, never `DELETE`. Tests extend the isolation matrix: a context of brand A reads and writes nothing of brand B in every new table, and no context sees no rows.

## 9. Indexes

Orders by `(brand_id, source, created_at)`; tasks by `(branch_id, status, due_at)` for the production board; assignments by `(rider_staff_id, status)` for a rider's list; refunds by `(brand_id, status, requested_at)` for the approval queue; documents by `(order_id)` and the unique number; jobs by `(status, next_attempt_at)` for the worker and `(customer_id, created_at)` for support; notes and activity by `(order_id, created_at)`.

## 10. Seed and tests

No business data is seeded. `order_policy` rows are created on demand by the admin screen; with none, the service uses the defaults in 4.4. Database tests: every machine trigger matches `orders.ts`; the amendment path (allowed only before production, only with a matching revision, totals must match, old revision untouched); one live task per line; production cannot start below the paid minimum; one open assignment per order; refund never above paid, approver differs from requester, double refund with one key is one row; document numbers sequential and gap-free under concurrency and after a rollback; outbox idempotency; append-only tables reject update and delete; isolation matrix for all 13 tables.

## 11. Questions for the owner

1. **Plan deviations** (3.1, 5.2): derive production state from the tasks instead of storing it on the order, and merge delivery attempts into assignments. OK, or do you want the plan's columns and table?
2. **Edit window**: edits end when the first production task starts (the gate in 3.1). Do you want a stricter or looser rule, for example "no edits within 24 hours of delivery" even before production starts?
3. **Minimum paid before production** (4.4): default 0 percent (no payment needed). For custom cakes do you want a default such as 50 percent, and should walk-in orders paid in cash at the till count as paid?
4. **Second approver** for large refunds: the threshold in AED, or none for now.
5. **Document numbers**: format `INV-<brand prefix>-<year>-000001`, one counter per brand, market, kind and year. Acceptable, or do you need a different format for UAE tax invoices?
6. **Notification retention**: clear recipient and variables 180 days after sending? (Keeps the log for support without keeping personal data indefinitely.)
7. **Customer notes**: internal only and never shown to the customer. Agreed?
8. **Proof of delivery**: a note plus an optional photo, as in 5.2. Do you also need a recipient signature?

## 12. Implementation plan once approved

1. Update `schema.prisma` (enums, columns, 13 models) and write the migration `order_management` with the triggers, functions, counters and policies above.
2. Extend the freeze, draft-only and history triggers as described in 3.1 and 3.2, keeping existing behaviour for orders without an amendment (the 891 existing tests must stay green).
3. Add `order_management` database tests (section 10) and extend the machine-comparison test to the four new machines.
4. Update `DATABASE.md`, `ORDER-MANAGEMENT.md`, `PROGRESS.md`, `CHANGELOG.md`, `TESTING.md` and `DECISIONS.md`, then continue with step 6.3.
