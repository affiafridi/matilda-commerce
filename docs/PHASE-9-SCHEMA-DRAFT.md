# Phase 9 Step 9.2: Finance and Reporting Schema Draft

**Status: APPROVED by the owner on 2026-12-18 ("Approve the schema"), with section 10 and the recommended answers in section 11.** Migration `finance_reporting`.

Decisions this draft relies on: D9-01 (append-only money record), D9-02 (market-local business day), D9-03 (orders taken against money received), D9-04 (no currency conversion), D9-05 (cash on delivery), D9-06 (day close and corrections), D9-07 (exports), D9-08 (daily summary), D9-12 (rider cash limit). Shared contract: `packages/validation/src/finance.ts` (step 9.1).

## 1. Rules that apply to every table below

1. **Brand column on every row**, composite keys `(id, brand_id)` against cross-brand links. All 7 new tables are brand-keyed. Branches are shared between brands, but money is not: a rider who carries cash for two brands hands each brand's cash over separately (question 1).
2. **Forced row-level security**, one policy per table: `USING (brand_id = ANY (app_brand_ids()) OR app_is_platform())` with the same `WITH CHECK`, as in every earlier phase. Market and branch scope are checked by the API on top.
3. **Append-only money**: `finance_entry` rejects `UPDATE` and `DELETE` by trigger, and the app role has those privileges revoked. A mistake is put right with a new `CORRECTION` entry (D9-06).
4. **Status columns** are enums matching `finance.ts`; triggers enforce the allowed transitions, and a test compares both lists.
5. Money is `Int` minor units (an entry above AED 21 million is refused); report sums use `bigint` in SQL. IDs UUIDv7, instants `timestamptz`, business days `date`, names `snake_case` through `@map`.
6. **Audit**: every staff action writes an audit row in the same transaction, including the totals of a day close.

## 2. Enums

```prisma
enum FinanceEntryKind     { RECEIPT REFUND CASH_DIFFERENCE CORRECTION }
enum MoneyMethod          { CASH CARD_MACHINE BANK_TRANSFER ONLINE_CARD OTHER }
enum CashCollectionStatus { WITH_RIDER HANDED_OVER }
enum CashHandoverStatus   { COUNTED NEEDS_APPROVAL APPROVED CANCELLED }
enum DayCloseStatus       { CLOSED REOPENED }
enum ExportStatus         { QUEUED RUNNING READY FAILED EXPIRED }
```

## 3. The money record (D9-01, D9-02)

```prisma
model FinanceEntry {
  id; brandId; marketId
  branchId?                    // null for website payments taken before a branch is chosen
  currencyCode
  kind FinanceEntryKind
  method MoneyMethod
  amountMinor Int              // signed: receipts > 0, refunds < 0, the others either way, never 0
  occurredAt                   // when the money moved
  businessDay Date             // set by trigger from occurredAt in the market's time zone
  orderId?; paymentId?; paymentAttemptId?; refundId?; cashHandoverId?; dayCloseId?
  sourceKey String             // one per real event: "attempt:<id>", "refund:<id>", "handover:<id>", ...
  reason?                      // required for CASH_DIFFERENCE and CORRECTION (check)
  recordedByStaffId?
  createdAt
  @@unique([brandId, sourceKey])
  @@index([brandId, businessDay]); @@index([brandId, branchId, businessDay]); @@index([orderId, brandId])
}
```

- **Written in the same transaction** as the event it records: a successful payment attempt (manual receipt now, website card later), a completed refund, an approved cash difference, a day-close difference, a correction. The unique `source_key` makes a repeated call a no-op, so money cannot be counted twice.
- **Business day** is never sent by the API: a trigger computes it from `occurred_at` in the market's time zone (Asia/Dubai for the UAE), so 23:59 and 00:01 land on the right days. Corrections are the exception: they name the day they correct (it must not be in the future).
- **Checks**: the sign fits the kind; `ONLINE_CARD` only with a payment attempt; a correction or difference has a reason.
- **Backfill** in the migration: every successful payment attempt becomes a `RECEIPT` (method from the recorded receipt; `CASH` for cash on delivery, `ONLINE_CARD` for CCAvenue) and every completed refund a `REFUND`. A database test then compares the ledger with the totals on `payment` (paid less refunded) for every order.

## 4. Cash on delivery (D9-05, D9-12)

```prisma
model CashCollection {
  id; brandId; branchId; orderId
  deliveryAssignmentId          // one per rider trip (unique)
  riderStaffId; currencyCode
  dueMinor Int                  // cash still to pay on the order when the trip finished
  collectedMinor Int            // what the rider entered
  reason?                       // required when collected differs from due (check)
  status CashCollectionStatus @default(WITH_RIDER)
  cashHandoverId?
  collectedAt; createdAt
}
model CashHandover {
  id; brandId; branchId; riderStaffId; currencyCode
  expectedMinor Int             // sum of the collections included
  countedMinor Int              // what the branch person counted
  differenceMinor Int           // generated: counted - expected
  status CashHandoverStatus
  note?; idempotencyKey
  countedByStaffId; countedAt
  decidedByStaffId?; decidedAt?; decisionNote?
  createdAt
  @@unique([brandId, idempotencyKey])
}
model BranchFinanceSetting {
  brandId; branchId             // primary key (brandId, branchId)
  currencyCode
  riderCashLimitMinor Int?      // warning only; null = no limit
  updatedAt
}
```

- When a rider finishes a cash delivery they enter the amount collected; a row is created with `WITH_RIDER`. Due, collected and reason are frozen after that (trigger).
- A branch person with `finance.cash` chooses the rider's collections and enters the counted cash. A matching count is `COUNTED`; otherwise `NEEDS_APPROVAL`.
- **The payment is recorded when the handover is final** (`COUNTED`, or `APPROVED` by someone with `finance.reconcile`): each collection becomes a cash receipt on its order through the existing payment service, so the order is paid, its receipt issued and the ledger written. An approved difference adds one `CASH_DIFFERENCE` entry. A cancelled handover returns its collections to `WITH_RIDER` for a recount.
- A collection can be in one open handover only (partial unique index on `cash_collection_id` while the handover is not cancelled).

## 5. Day close (D9-06)

```prisma
model BranchDayClose {
  id; brandId; marketId; branchId
  businessDay Date; currencyCode
  status DayCloseStatus
  totals Json                   // money in and out per method at closing, from the ledger
  expectedCashMinor Int; countedCashMinor Int
  differenceMinor Int           // generated
  note?                         // required when there is a difference (check)
  closedByStaffId; closedAt
  reopenedByStaffId?; reopenedAt?; reopenReason?
  version Int @default(1)
  @@unique([brandId, branchId, businessDay, currencyCode])
}
```

- Closing writes the totals from the ledger and, if counted cash differs, a `CASH_DIFFERENCE` entry. (Implementation note, 2026-12-18: that entry, like a correction, carries the closed day as its business day rather than the day it was written.) Reopening (`finance.reconcile`, step-up) adds an entry that cancels that difference; closing again writes a new one. The previous totals stay in the audit log.
- A day cannot be closed while it is still running in the market's time zone, or while a handover of that day waits for approval.

## 6. Report speed (D9-08)

```prisma
model DailySalesSummary {
  brandId; marketId; branchId?; businessDay Date; currencyCode; source OrderSource
  ordersCount Int; itemsCount Int
  subtotalMinor BigInt; discountMinor BigInt; deliveryFeeMinor BigInt; taxMinor BigInt; totalMinor BigInt
  cancelledCount Int; cancelledTotalMinor BigInt
  newCustomerOrders Int
  refreshedAt
  @@unique([brandId, marketId, branchId, businessDay, currencyCode, source])  // NULLS NOT DISTINCT
}
```

- "Orders taken" by the day the order was confirmed (D9-03). Rebuilt by a job every 15 minutes for the last 3 days, on every day close, and in full on request. Today is always read live, so the table never makes today look wrong.
- Existing `customer_order` gains an index on `(brand_id, confirmed_at)` for these queries.

## 7. Exports (D9-07)

```prisma
model ExportJob {
  id; brandId; kind String           // a value of EXPORT_KINDS (check)
  filter Json; includePersonalData Boolean
  status ExportStatus @default(QUEUED)
  requestedByStaffId
  rowCount?; fileKey?; fileBytes?; error?
  createdAt; startedAt?; finishedAt?; expiresAt?; downloadedAt?
}
```

- The file is written to the media storage (local disk in development) and deleted when it expires after 24 hours; the row is kept 13 months as a record of who exported what.
- Only the person who asked can download it, and each download is audited.

## 8. Changes to existing tables

- `customer_order`: index `(brand_id, confirmed_at)`.
- `customer_order`: two partial indexes added during the Phase 9 check (2026-12-18, before the migration was applied), so "is this the customer's first order?" does not scan the brand's orders once per order: `(brand_id, customer_id, confirmed_at)` for orders with an account, and `(brand_id, lower(contact_email), confirmed_at)` for guest orders.
- No columns change. The manual payment form already stores the method; the ledger copies it.

## 9. Permissions checked by the API

| Tables | Read | Write |
|---|---|---|
| Money record | `finance.view` | written only by the payment, refund and finance services; corrections `finance.reconcile` |
| Cash collections | `finance.view`, or the rider for their own trips | the rider (`delivery.update`, own trip only) |
| Cash handovers | `finance.view` or `finance.cash` | `finance.cash` to count; `finance.reconcile` to approve or cancel |
| Day close | `finance.view` or `finance.cash` | `finance.cash` to close; `finance.reconcile` to reopen |
| Branch finance settings | `finance.view` | `finance.reconcile` |
| Daily summary | through the reports only | the job |
| Exports | the person who asked | `finance.export` or `orders.export` (step-up) |

Branch scope: a Branch Manager sees and acts only on the branches in their grants.

## 10. Differences from the approved plan, for your approval

| # | Plan said | Draft proposes | Why |
|---|---|---|---|
| 1 | Handovers and day close per branch | Per **brand** and branch | Branches serve several brands, but each brand's money is kept apart (row-level security) |
| 2 | Rider cash limit "per branch" | `branch_finance_setting` per brand and branch | Branches are shared; the limit is in that brand's currency |
| 3 | Not detailed | The payment on a cash order is recorded when the handover is final, not at the door | Money counts as received when the branch has it |
| 4 | Not listed | Day-close differences also go into the money record | The ledger then always adds up to the counted cash |

## 11. Open questions (recommendation first)

1. **Brands sharing a rider:** count each brand's cash separately (recommended; Matilda Cake is not live yet), or one count across brands split afterwards.
2. **Approving differences:** the person approving must be someone other than the person who counted (recommended), or the same person may approve.
3. **Record a payment on cash-on-delivery orders:** once a rider trip exists, cash for that order goes only through the rider handover and Record a payment offers bank transfer, card machine and other (recommended); or staff may still record cash by hand.
4. **Retention:** export files 24 hours, export records 13 months, the money record kept for good (recommended; UAE tax rules require financial records to be kept for several years, and your accountant can confirm how long).

## 12. After approval

Migration `finance_reporting`, `schema.prisma`, triggers (append-only, business day, state machines, frozen amounts), backfill with the matching check, and database tests for isolation, append-only rules, double counting, state machines, the business day at midnight, and the backfill check.
