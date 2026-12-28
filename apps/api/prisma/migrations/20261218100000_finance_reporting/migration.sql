-- Phase 9 step 9.2: finance and reporting (docs/PHASE-9-SCHEMA-DRAFT.md, approved 2026-12-18).
-- Generated tables, keys and indexes first; checks, triggers, privileges, row-level security and the
-- backfill of the money record follow by hand.

-- CreateEnum
CREATE TYPE "FinanceEntryKind" AS ENUM ('RECEIPT', 'REFUND', 'CASH_DIFFERENCE', 'CORRECTION');

-- CreateEnum
CREATE TYPE "MoneyMethod" AS ENUM ('CASH', 'CARD_MACHINE', 'BANK_TRANSFER', 'ONLINE_CARD', 'OTHER');

-- CreateEnum
CREATE TYPE "CashCollectionStatus" AS ENUM ('WITH_RIDER', 'HANDED_OVER');

-- CreateEnum
CREATE TYPE "CashHandoverStatus" AS ENUM ('COUNTED', 'NEEDS_APPROVAL', 'APPROVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DayCloseStatus" AS ENUM ('CLOSED', 'REOPENED');

-- CreateEnum
CREATE TYPE "ExportStatus" AS ENUM ('QUEUED', 'RUNNING', 'READY', 'FAILED', 'EXPIRED');

-- CreateTable
CREATE TABLE "finance_entry" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "market_id" UUID NOT NULL,
    "branch_id" UUID,
    "currency_code" CHAR(3) NOT NULL,
    "kind" "FinanceEntryKind" NOT NULL,
    "method" "MoneyMethod" NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "occurred_at" TIMESTAMPTZ NOT NULL,
    "business_day" DATE NOT NULL DEFAULT CURRENT_DATE,
    "order_id" UUID,
    "payment_id" UUID,
    "payment_attempt_id" UUID,
    "refund_id" UUID,
    "cash_handover_id" UUID,
    "day_close_id" UUID,
    "source_key" TEXT NOT NULL,
    "reason" TEXT,
    "recorded_by_staff_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_collection" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "delivery_assignment_id" UUID NOT NULL,
    "rider_staff_id" UUID NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "due_minor" INTEGER NOT NULL,
    "collected_minor" INTEGER NOT NULL,
    "reason" TEXT,
    "status" "CashCollectionStatus" NOT NULL DEFAULT 'WITH_RIDER',
    "cash_handover_id" UUID,
    "collected_at" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "cash_collection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_handover" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "rider_staff_id" UUID NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "expected_minor" INTEGER NOT NULL,
    "counted_minor" INTEGER NOT NULL,
    "difference_minor" INTEGER NOT NULL,
    "status" "CashHandoverStatus" NOT NULL,
    "note" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "counted_by_staff_id" UUID NOT NULL,
    "counted_at" TIMESTAMPTZ NOT NULL,
    "decided_by_staff_id" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "cash_handover_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branch_finance_setting" (
    "brand_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "rider_cash_limit_minor" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "branch_finance_setting_pkey" PRIMARY KEY ("brand_id","branch_id")
);

-- CreateTable
CREATE TABLE "branch_day_close" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "market_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "business_day" DATE NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "status" "DayCloseStatus" NOT NULL DEFAULT 'CLOSED',
    "totals" JSONB NOT NULL DEFAULT '{}',
    "expected_cash_minor" INTEGER NOT NULL,
    "counted_cash_minor" INTEGER NOT NULL,
    "difference_minor" INTEGER NOT NULL,
    "note" TEXT,
    "closed_by_staff_id" UUID NOT NULL,
    "closed_at" TIMESTAMPTZ NOT NULL,
    "reopened_by_staff_id" UUID,
    "reopened_at" TIMESTAMPTZ,
    "reopen_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "branch_day_close_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_sales_summary" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "market_id" UUID NOT NULL,
    "branch_id" UUID,
    "business_day" DATE NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "source" "OrderSource" NOT NULL,
    "orders_count" INTEGER NOT NULL,
    "items_count" INTEGER NOT NULL,
    "subtotal_minor" BIGINT NOT NULL,
    "discount_minor" BIGINT NOT NULL,
    "delivery_fee_minor" BIGINT NOT NULL,
    "tax_minor" BIGINT NOT NULL,
    "total_minor" BIGINT NOT NULL,
    "cancelled_count" INTEGER NOT NULL,
    "cancelled_total_minor" BIGINT NOT NULL,
    "new_customer_orders" INTEGER NOT NULL,
    "refreshed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_sales_summary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "export_job" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "filter" JSONB NOT NULL,
    "include_personal_data" BOOLEAN NOT NULL DEFAULT false,
    "status" "ExportStatus" NOT NULL DEFAULT 'QUEUED',
    "requested_by_staff_id" UUID NOT NULL,
    "row_count" INTEGER,
    "file_key" TEXT,
    "file_bytes" INTEGER,
    "error" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ,
    "finished_at" TIMESTAMPTZ,
    "expires_at" TIMESTAMPTZ,
    "downloaded_at" TIMESTAMPTZ,

    CONSTRAINT "export_job_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "finance_entry_brand_id_business_day_idx" ON "finance_entry"("brand_id", "business_day");

-- CreateIndex
CREATE INDEX "finance_entry_brand_id_branch_id_business_day_idx" ON "finance_entry"("brand_id", "branch_id", "business_day");

-- CreateIndex
CREATE INDEX "finance_entry_market_id_brand_id_idx" ON "finance_entry"("market_id", "brand_id");

-- CreateIndex
CREATE INDEX "finance_entry_order_id_brand_id_idx" ON "finance_entry"("order_id", "brand_id");

-- CreateIndex
CREATE INDEX "finance_entry_payment_id_brand_id_idx" ON "finance_entry"("payment_id", "brand_id");

-- CreateIndex
CREATE INDEX "finance_entry_payment_attempt_id_brand_id_idx" ON "finance_entry"("payment_attempt_id", "brand_id");

-- CreateIndex
CREATE INDEX "finance_entry_refund_id_brand_id_idx" ON "finance_entry"("refund_id", "brand_id");

-- CreateIndex
CREATE INDEX "finance_entry_cash_handover_id_brand_id_idx" ON "finance_entry"("cash_handover_id", "brand_id");

-- CreateIndex
CREATE INDEX "finance_entry_day_close_id_brand_id_idx" ON "finance_entry"("day_close_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "finance_entry_id_brand_id_key" ON "finance_entry"("id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "finance_entry_brand_id_source_key_key" ON "finance_entry"("brand_id", "source_key");

-- CreateIndex
CREATE UNIQUE INDEX "cash_collection_delivery_assignment_id_key" ON "cash_collection"("delivery_assignment_id");

-- CreateIndex
CREATE INDEX "cash_collection_order_id_brand_id_idx" ON "cash_collection"("order_id", "brand_id");

-- CreateIndex
CREATE INDEX "cash_collection_cash_handover_id_brand_id_idx" ON "cash_collection"("cash_handover_id", "brand_id");

-- CreateIndex
CREATE INDEX "cash_collection_brand_id_branch_id_rider_staff_id_status_idx" ON "cash_collection"("brand_id", "branch_id", "rider_staff_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "cash_collection_id_brand_id_key" ON "cash_collection"("id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_collection_delivery_assignment_id_brand_id_key" ON "cash_collection"("delivery_assignment_id", "brand_id");

-- CreateIndex
CREATE INDEX "cash_handover_brand_id_branch_id_status_idx" ON "cash_handover"("brand_id", "branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "cash_handover_id_brand_id_key" ON "cash_handover"("id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_handover_brand_id_idempotency_key_key" ON "cash_handover"("brand_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "branch_day_close_market_id_brand_id_idx" ON "branch_day_close"("market_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "branch_day_close_id_brand_id_key" ON "branch_day_close"("id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "branch_day_close_brand_id_branch_id_business_day_currency_c_key" ON "branch_day_close"("brand_id", "branch_id", "business_day", "currency_code");

-- CreateIndex
CREATE INDEX "daily_sales_summary_brand_id_business_day_idx" ON "daily_sales_summary"("brand_id", "business_day");

-- CreateIndex
CREATE INDEX "daily_sales_summary_market_id_brand_id_idx" ON "daily_sales_summary"("market_id", "brand_id");

-- CreateIndex
CREATE INDEX "export_job_brand_id_requested_by_staff_id_created_at_idx" ON "export_job"("brand_id", "requested_by_staff_id", "created_at");

-- CreateIndex
CREATE INDEX "export_job_status_expires_at_idx" ON "export_job"("status", "expires_at");

-- CreateIndex
CREATE INDEX "customer_order_brand_id_confirmed_at_idx" ON "customer_order"("brand_id", "confirmed_at");

-- CreateIndex
CREATE UNIQUE INDEX "payment_attempt_id_brand_id_key" ON "payment_attempt"("id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_assignment_id_brand_id_key" ON "delivery_assignment"("id", "brand_id");

-- AddForeignKey
ALTER TABLE "finance_entry" ADD CONSTRAINT "finance_entry_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_entry" ADD CONSTRAINT "finance_entry_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_entry" ADD CONSTRAINT "finance_entry_order_id_brand_id_fkey" FOREIGN KEY ("order_id", "brand_id") REFERENCES "customer_order"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_entry" ADD CONSTRAINT "finance_entry_payment_id_brand_id_fkey" FOREIGN KEY ("payment_id", "brand_id") REFERENCES "payment"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_entry" ADD CONSTRAINT "finance_entry_payment_attempt_id_brand_id_fkey" FOREIGN KEY ("payment_attempt_id", "brand_id") REFERENCES "payment_attempt"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_entry" ADD CONSTRAINT "finance_entry_refund_id_brand_id_fkey" FOREIGN KEY ("refund_id", "brand_id") REFERENCES "refund"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_entry" ADD CONSTRAINT "finance_entry_cash_handover_id_brand_id_fkey" FOREIGN KEY ("cash_handover_id", "brand_id") REFERENCES "cash_handover"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_entry" ADD CONSTRAINT "finance_entry_day_close_id_brand_id_fkey" FOREIGN KEY ("day_close_id", "brand_id") REFERENCES "branch_day_close"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_collection" ADD CONSTRAINT "cash_collection_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_collection" ADD CONSTRAINT "cash_collection_order_id_brand_id_fkey" FOREIGN KEY ("order_id", "brand_id") REFERENCES "customer_order"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_collection" ADD CONSTRAINT "cash_collection_delivery_assignment_id_brand_id_fkey" FOREIGN KEY ("delivery_assignment_id", "brand_id") REFERENCES "delivery_assignment"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_collection" ADD CONSTRAINT "cash_collection_cash_handover_id_brand_id_fkey" FOREIGN KEY ("cash_handover_id", "brand_id") REFERENCES "cash_handover"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_handover" ADD CONSTRAINT "cash_handover_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_finance_setting" ADD CONSTRAINT "branch_finance_setting_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_day_close" ADD CONSTRAINT "branch_day_close_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_day_close" ADD CONSTRAINT "branch_day_close_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_sales_summary" ADD CONSTRAINT "daily_sales_summary_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_sales_summary" ADD CONSTRAINT "daily_sales_summary_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "export_job" ADD CONSTRAINT "export_job_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ====================================================================================================
-- Hand-written part
-- ====================================================================================================

-- Daily summary key: branch may be empty, and empty branches still count as one key (D9-08).
CREATE UNIQUE INDEX "daily_sales_summary_key" ON "daily_sales_summary"
  ("brand_id", "market_id", "branch_id", "business_day", "currency_code", "source") NULLS NOT DISTINCT;

-- Checks ---------------------------------------------------------------------------------------------
ALTER TABLE "finance_entry"
  ADD CONSTRAINT "finance_entry_amount_sign" CHECK (
    "amount_minor" <> 0
    AND ("kind" <> 'RECEIPT' OR "amount_minor" > 0)
    AND ("kind" <> 'REFUND' OR "amount_minor" < 0)),
  ADD CONSTRAINT "finance_entry_reason" CHECK (
    "kind" NOT IN ('CASH_DIFFERENCE', 'CORRECTION') OR length(btrim(COALESCE("reason", ''))) >= 3),
  ADD CONSTRAINT "finance_entry_online_receipt" CHECK (
    "method" <> 'ONLINE_CARD' OR "kind" <> 'RECEIPT' OR "payment_attempt_id" IS NOT NULL),
  ADD CONSTRAINT "finance_entry_source_key" CHECK (length("source_key") BETWEEN 3 AND 200);

ALTER TABLE "cash_collection"
  ADD CONSTRAINT "cash_collection_amounts" CHECK ("due_minor" >= 0 AND "collected_minor" >= 0),
  ADD CONSTRAINT "cash_collection_reason" CHECK (
    "collected_minor" = "due_minor" OR length(btrim(COALESCE("reason", ''))) >= 3),
  ADD CONSTRAINT "cash_collection_handover" CHECK (
    ("status" = 'HANDED_OVER') = ("cash_handover_id" IS NOT NULL));

ALTER TABLE "cash_handover"
  ADD CONSTRAINT "cash_handover_amounts" CHECK (
    "expected_minor" >= 0 AND "counted_minor" >= 0
    AND "difference_minor" = "counted_minor" - "expected_minor"),
  -- A matching count is final at once; only a difference waits for a decision.
  ADD CONSTRAINT "cash_handover_status_fits" CHECK (("status" = 'COUNTED') = ("difference_minor" = 0)),
  ADD CONSTRAINT "cash_handover_decision" CHECK (
    ("status" IN ('APPROVED', 'CANCELLED')) = (
      "decided_by_staff_id" IS NOT NULL AND "decided_at" IS NOT NULL
      AND length(btrim(COALESCE("decision_note", ''))) >= 5)),
  -- Someone other than the person who counted approves a difference (schema question 2).
  ADD CONSTRAINT "cash_handover_four_eyes" CHECK (
    "decided_by_staff_id" IS NULL OR "decided_by_staff_id" <> "counted_by_staff_id");

ALTER TABLE "branch_finance_setting"
  ADD CONSTRAINT "branch_finance_setting_limit" CHECK (
    "rider_cash_limit_minor" IS NULL OR "rider_cash_limit_minor" >= 0);

ALTER TABLE "branch_day_close"
  ADD CONSTRAINT "branch_day_close_amounts" CHECK (
    "expected_cash_minor" >= 0 AND "counted_cash_minor" >= 0
    AND "difference_minor" = "counted_cash_minor" - "expected_cash_minor"),
  ADD CONSTRAINT "branch_day_close_note" CHECK (
    "difference_minor" = 0 OR length(btrim(COALESCE("note", ''))) >= 3),
  ADD CONSTRAINT "branch_day_close_reopen" CHECK (
    "status" <> 'REOPENED' OR (
      "reopened_by_staff_id" IS NOT NULL AND "reopened_at" IS NOT NULL
      AND length(btrim(COALESCE("reopen_reason", ''))) >= 5)),
  ADD CONSTRAINT "branch_day_close_version" CHECK ("version" >= 1),
  ADD CONSTRAINT "branch_day_close_totals" CHECK (jsonb_typeof("totals") = 'object');

ALTER TABLE "daily_sales_summary"
  ADD CONSTRAINT "daily_sales_summary_counts" CHECK (
    "orders_count" >= 0 AND "items_count" >= 0 AND "cancelled_count" >= 0
    AND "new_customer_orders" >= 0);

-- Kept in step with EXPORT_KINDS in packages/validation/src/finance.ts (a test compares them).
ALTER TABLE "export_job"
  ADD CONSTRAINT "export_job_kind" CHECK ("kind" IN (
    'sales-summary', 'money-received', 'outstanding', 'refunds', 'tax', 'cash-days', 'deliveries',
    'riders', 'orders', 'production', 'products', 'customers', 'channels', 'order-value', 'ledger',
    'order-list')),
  ADD CONSTRAINT "export_job_filter" CHECK (jsonb_typeof("filter") = 'object'),
  ADD CONSTRAINT "export_job_counts" CHECK (
    ("row_count" IS NULL OR "row_count" >= 0) AND ("file_bytes" IS NULL OR "file_bytes" >= 0)),
  ADD CONSTRAINT "export_job_ready" CHECK (
    "status" <> 'READY' OR ("file_key" IS NOT NULL AND "expires_at" IS NOT NULL));

-- "Is this the customer's first order?" (new against returning customers, D9-08): one lookup per
-- order, by account or, for guests, by email. Without these each lookup scans the brand's orders.
CREATE INDEX "customer_order_first_by_customer_idx"
  ON "customer_order" ("brand_id", "customer_id", "confirmed_at")
  WHERE "customer_id" IS NOT NULL;
CREATE INDEX "customer_order_first_by_guest_idx"
  ON "customer_order" ("brand_id", lower("contact_email"), "confirmed_at")
  WHERE "customer_id" IS NULL;

-- The money record: business day, consistency, append-only (D9-01, D9-02, D9-06) ---------------------
CREATE FUNCTION finance_assert_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE tz text; today date; o record;
BEGIN
  SELECT m."timezone" INTO tz FROM "market" m WHERE m."id" = NEW."market_id" AND m."brand_id" = NEW."brand_id";
  IF tz IS NULL THEN
    RAISE EXCEPTION 'The market does not belong to this brand' USING ERRCODE = '23503';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "market_currency" mc
                 WHERE mc."market_id" = NEW."market_id" AND mc."currency_code" = NEW."currency_code") THEN
    RAISE EXCEPTION 'The currency is not used in this market' USING ERRCODE = '23514';
  END IF;
  today := (now() AT TIME ZONE tz)::date;
  IF NEW."kind" = 'CORRECTION' OR NEW."day_close_id" IS NOT NULL THEN
    -- A correction, and a day close's counted difference, name the day they belong to, which
    -- cannot be in the future.
    IF NEW."business_day" > today THEN
      RAISE EXCEPTION 'A correction cannot be for a future day' USING ERRCODE = '23514';
    END IF;
  ELSE
    -- Everything else lands on the market-local day the money moved, midnight to midnight.
    NEW."business_day" := (NEW."occurred_at" AT TIME ZONE tz)::date;
  END IF;
  IF NEW."order_id" IS NOT NULL THEN
    SELECT "market_id", "currency_code" INTO o FROM "customer_order"
      WHERE "id" = NEW."order_id" AND "brand_id" = NEW."brand_id";
    IF o."market_id" IS DISTINCT FROM NEW."market_id" OR o."currency_code" IS DISTINCT FROM NEW."currency_code" THEN
      RAISE EXCEPTION 'The entry must use the order''s market and currency' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "finance_entry_check" BEFORE INSERT ON "finance_entry"
  FOR EACH ROW EXECUTE FUNCTION finance_assert_entry();
CREATE TRIGGER "finance_entry_no_row_change" BEFORE UPDATE OR DELETE ON "finance_entry"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_row_change();

-- Cash on delivery: amounts frozen once entered; the trip must match (D9-05) ------------------------
CREATE FUNCTION finance_assert_cash_collection() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'WITH_RIDER' THEN
      RAISE EXCEPTION 'Collected cash starts with the rider' USING ERRCODE = '23514';
    END IF;
    SELECT "order_id", "branch_id", "rider_staff_id" INTO a FROM "delivery_assignment"
      WHERE "id" = NEW."delivery_assignment_id" AND "brand_id" = NEW."brand_id";
    IF a."order_id" IS DISTINCT FROM NEW."order_id" OR a."branch_id" IS DISTINCT FROM NEW."branch_id"
       OR a."rider_staff_id" IS DISTINCT FROM NEW."rider_staff_id" THEN
      RAISE EXCEPTION 'The cash must match the order, branch and rider of the trip' USING ERRCODE = '23514';
    END IF;
  ELSIF (to_jsonb(NEW) - 'status' - 'cash_handover_id' - 'updated_at')
        IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'cash_handover_id' - 'updated_at') THEN
    RAISE EXCEPTION 'Collected cash cannot be edited once entered' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "cash_collection_check" BEFORE INSERT OR UPDATE ON "cash_collection"
  FOR EACH ROW EXECUTE FUNCTION finance_assert_cash_collection();

CREATE FUNCTION finance_assert_cash_handover() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" NOT IN ('COUNTED', 'NEEDS_APPROVAL') THEN
      RAISE EXCEPTION 'A handover starts as counted or waiting for approval' USING ERRCODE = '23514';
    END IF;
  ELSIF (to_jsonb(NEW) - 'status' - 'decided_by_staff_id' - 'decided_at' - 'decision_note' - 'updated_at')
        IS DISTINCT FROM
        (to_jsonb(OLD) - 'status' - 'decided_by_staff_id' - 'decided_at' - 'decision_note' - 'updated_at') THEN
    RAISE EXCEPTION 'A counted handover cannot be edited; cancel it and count again' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "cash_handover_check" BEFORE INSERT OR UPDATE ON "cash_handover"
  FOR EACH ROW EXECUTE FUNCTION finance_assert_cash_handover();

-- A handover only takes cash of its own branch and rider that is still with the rider.
CREATE FUNCTION finance_assert_collection_handover() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE h record;
BEGIN
  IF NEW."cash_handover_id" IS NOT NULL AND NEW."cash_handover_id" IS DISTINCT FROM OLD."cash_handover_id" THEN
    IF OLD."cash_handover_id" IS NOT NULL THEN
      RAISE EXCEPTION 'This cash is already in another handover' USING ERRCODE = '23514';
    END IF;
    SELECT "branch_id", "rider_staff_id", "currency_code" INTO h FROM "cash_handover"
      WHERE "id" = NEW."cash_handover_id" AND "brand_id" = NEW."brand_id";
    IF h."branch_id" IS DISTINCT FROM NEW."branch_id" OR h."rider_staff_id" IS DISTINCT FROM NEW."rider_staff_id"
       OR h."currency_code" IS DISTINCT FROM NEW."currency_code" THEN
      RAISE EXCEPTION 'The handover is for another branch, rider or currency' USING ERRCODE = '23514';
    END IF;
  END IF;
  -- Cash goes back to the rider only when its handover was cancelled for a recount.
  IF OLD."cash_handover_id" IS NOT NULL AND NEW."cash_handover_id" IS NULL AND NOT EXISTS (
       SELECT 1 FROM "cash_handover" WHERE "id" = OLD."cash_handover_id" AND "brand_id" = OLD."brand_id"
       AND "status" = 'CANCELLED') THEN
    RAISE EXCEPTION 'Counted cash stays counted; cancel the handover first' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "cash_collection_handover_check" BEFORE UPDATE OF "cash_handover_id" ON "cash_collection"
  FOR EACH ROW EXECUTE FUNCTION finance_assert_collection_handover();

-- At commit, a new handover's expected amount is exactly the cash attached to it.
CREATE FUNCTION finance_assert_handover_total() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total bigint;
BEGIN
  SELECT COALESCE(SUM("collected_minor"), 0) INTO total FROM "cash_collection"
    WHERE "cash_handover_id" = NEW."id" AND "brand_id" = NEW."brand_id";
  IF total <> NEW."expected_minor" THEN
    RAISE EXCEPTION 'The handover expects % but its deliveries add up to %', NEW."expected_minor", total
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER "cash_handover_total" AFTER INSERT ON "cash_handover"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_assert_handover_total();

-- Day close: one branch, day and currency; a running or future day cannot be closed (D9-06) ---------
CREATE FUNCTION finance_assert_day_close() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE tz text;
BEGIN
  IF TG_OP = 'UPDATE' AND (
       NEW."brand_id", NEW."market_id", NEW."branch_id", NEW."business_day", NEW."currency_code")
       IS DISTINCT FROM (OLD."brand_id", OLD."market_id", OLD."branch_id", OLD."business_day", OLD."currency_code") THEN
    RAISE EXCEPTION 'A day close keeps its branch, day and currency' USING ERRCODE = '23514';
  END IF;
  IF NEW."status" = 'CLOSED' AND (TG_OP = 'INSERT' OR OLD."status" <> 'CLOSED') THEN
    SELECT "timezone" INTO tz FROM "market" WHERE "id" = NEW."market_id" AND "brand_id" = NEW."brand_id";
    IF NEW."business_day" >= (now() AT TIME ZONE tz)::date THEN
      RAISE EXCEPTION 'A day can be closed only after it has ended' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' AND NEW."status" <> 'CLOSED' THEN
    RAISE EXCEPTION 'A day close starts as closed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "branch_day_close_check" BEFORE INSERT OR UPDATE ON "branch_day_close"
  FOR EACH ROW EXECUTE FUNCTION finance_assert_day_close();

-- State machines, kept in step with packages/validation/src/finance.ts ------------------------------
CREATE FUNCTION phase9_transition_ok(machine text, from_state text, to_state text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT to_state = ANY (COALESCE(CASE machine
    WHEN 'cash_collection' THEN CASE from_state
      WHEN 'WITH_RIDER' THEN ARRAY['HANDED_OVER']
      WHEN 'HANDED_OVER' THEN ARRAY['WITH_RIDER']
    END
    WHEN 'cash_handover' THEN CASE from_state
      WHEN 'NEEDS_APPROVAL' THEN ARRAY['APPROVED', 'CANCELLED']
    END
    WHEN 'day_close' THEN CASE from_state
      WHEN 'CLOSED' THEN ARRAY['REOPENED']
      WHEN 'REOPENED' THEN ARRAY['CLOSED']
    END
    WHEN 'export' THEN CASE from_state
      WHEN 'QUEUED' THEN ARRAY['RUNNING', 'FAILED']
      WHEN 'RUNNING' THEN ARRAY['READY', 'FAILED']
      WHEN 'READY' THEN ARRAY['EXPIRED']
    END
  END, ARRAY[]::text[]))
$$;

CREATE FUNCTION phase9_assert_transition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_v text := to_jsonb(OLD) ->> 'status'; new_v text := to_jsonb(NEW) ->> 'status';
BEGIN
  IF old_v IS DISTINCT FROM new_v AND NOT phase9_transition_ok(TG_ARGV[0], old_v, new_v) THEN
    RAISE EXCEPTION 'A % cannot change from % to %', TG_ARGV[0], old_v, new_v USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "cash_collection_status_transition" BEFORE UPDATE OF "status" ON "cash_collection"
  FOR EACH ROW EXECUTE FUNCTION phase9_assert_transition('cash_collection');
CREATE TRIGGER "cash_handover_status_transition" BEFORE UPDATE OF "status" ON "cash_handover"
  FOR EACH ROW EXECUTE FUNCTION phase9_assert_transition('cash_handover');
CREATE TRIGGER "branch_day_close_status_transition" BEFORE UPDATE OF "status" ON "branch_day_close"
  FOR EACH ROW EXECUTE FUNCTION phase9_assert_transition('day_close');
CREATE TRIGGER "export_job_status_transition" BEFORE UPDATE OF "status" ON "export_job"
  FOR EACH ROW EXECUTE FUNCTION phase9_assert_transition('export');

-- Branch must serve the brand --------------------------------------------------------------------------
CREATE TRIGGER "finance_entry_branch_serves_brand" BEFORE INSERT ON "finance_entry"
  FOR EACH ROW EXECUTE FUNCTION delivery_assert_branch_serves_brand('branch_id');
CREATE TRIGGER "cash_collection_branch_serves_brand" BEFORE INSERT OR UPDATE OF "branch_id" ON "cash_collection"
  FOR EACH ROW EXECUTE FUNCTION delivery_assert_branch_serves_brand('branch_id');
CREATE TRIGGER "cash_handover_branch_serves_brand" BEFORE INSERT OR UPDATE OF "branch_id" ON "cash_handover"
  FOR EACH ROW EXECUTE FUNCTION delivery_assert_branch_serves_brand('branch_id');
CREATE TRIGGER "branch_finance_setting_serves_brand" BEFORE INSERT OR UPDATE OF "branch_id" ON "branch_finance_setting"
  FOR EACH ROW EXECUTE FUNCTION delivery_assert_branch_serves_brand('branch_id');
CREATE TRIGGER "branch_day_close_branch_serves_brand" BEFORE INSERT OR UPDATE OF "branch_id" ON "branch_day_close"
  FOR EACH ROW EXECUTE FUNCTION delivery_assert_branch_serves_brand('branch_id');
CREATE TRIGGER "daily_sales_summary_branch_serves_brand" BEFORE INSERT OR UPDATE OF "branch_id" ON "daily_sales_summary"
  FOR EACH ROW EXECUTE FUNCTION delivery_assert_branch_serves_brand('branch_id');

-- Privileges: the money record is never changed; finance rows are never deleted by the app ----------
REVOKE UPDATE, DELETE ON "finance_entry" FROM matilda_app;
REVOKE DELETE ON "cash_collection", "cash_handover", "branch_day_close", "export_job" FROM matilda_app;

-- Row-level security on every new table (all 7 are brand-keyed) -------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'finance_entry', 'cash_collection', 'cash_handover', 'branch_finance_setting', 'branch_day_close',
    'daily_sales_summary', 'export_job']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING ("brand_id" = ANY (app_brand_ids()) OR app_is_platform()) WITH CHECK ("brand_id" = ANY (app_brand_ids()) OR app_is_platform())',
      t || '_scope', t);
  END LOOP;
END $$;

-- Matching check: orders whose money record differs from their payment (paid less refunded) ---------
-- Runs with the caller's scope; used by the backfill test and later shown as a report.
CREATE FUNCTION finance_ledger_mismatches()
RETURNS TABLE ("order_id" uuid, "brand_id" uuid, "ledger_minor" bigint, "payment_minor" bigint)
LANGUAGE sql STABLE AS $$
  SELECT p."order_id", p."brand_id",
         COALESCE(SUM(e."amount_minor") FILTER (WHERE e."kind" IN ('RECEIPT', 'REFUND')), 0)::bigint,
         (p."paid_minor" - p."refunded_minor")::bigint
  FROM "payment" p
  LEFT JOIN "finance_entry" e ON e."payment_id" = p."id" AND e."brand_id" = p."brand_id"
  GROUP BY p."id", p."order_id", p."brand_id", p."paid_minor", p."refunded_minor"
  HAVING COALESCE(SUM(e."amount_minor") FILTER (WHERE e."kind" IN ('RECEIPT', 'REFUND')), 0)
         <> p."paid_minor" - p."refunded_minor"
$$;

-- Backfill of the money record from payments and refunds made before Phase 9 ------------------------
-- Runs with platform scope (row-level security is forced, also for the owner), then gives it back.
SELECT set_config('app.platform', 'on', false);

INSERT INTO "finance_entry" (
  "id", "brand_id", "market_id", "branch_id", "currency_code", "kind", "method", "amount_minor",
  "occurred_at", "order_id", "payment_id", "payment_attempt_id", "source_key", "recorded_by_staff_id")
SELECT gen_random_uuid(), a."brand_id", o."market_id", o."branch_id", a."currency_code", 'RECEIPT',
       (CASE
          WHEN p."provider" = 'CCAVENUE' THEN 'ONLINE_CARD'
          WHEN a."request_summary" ->> 'method' IN ('CASH', 'CARD_MACHINE', 'BANK_TRANSFER', 'OTHER')
            THEN a."request_summary" ->> 'method'
          WHEN p."provider" = 'COD' THEN 'CASH'
          ELSE 'OTHER'
        END)::"MoneyMethod",
       a."amount_minor", COALESCE(a."verified_at", a."created_at"), p."order_id", p."id", a."id",
       'attempt:' || a."id",
       CASE WHEN a."request_summary" ->> 'recordedBy' ~ '^[0-9a-f-]{36}$'
            THEN (a."request_summary" ->> 'recordedBy')::uuid END
FROM "payment_attempt" a
JOIN "payment" p ON p."id" = a."payment_id" AND p."brand_id" = a."brand_id"
JOIN "customer_order" o ON o."id" = p."order_id" AND o."brand_id" = p."brand_id"
WHERE a."status" = 'SUCCEEDED' AND a."amount_minor" > 0;

INSERT INTO "finance_entry" (
  "id", "brand_id", "market_id", "branch_id", "currency_code", "kind", "method", "amount_minor",
  "occurred_at", "order_id", "payment_id", "refund_id", "source_key", "recorded_by_staff_id")
SELECT gen_random_uuid(), r."brand_id", o."market_id", o."branch_id", r."currency_code", 'REFUND',
       (CASE
          WHEN p."provider" = 'CCAVENUE' THEN 'ONLINE_CARD'
          WHEN o."payment_method" IN ('CASH', 'CARD_MACHINE', 'BANK_TRANSFER', 'OTHER') THEN o."payment_method"
          WHEN p."provider" = 'COD' THEN 'CASH'
          ELSE 'OTHER'
        END)::"MoneyMethod",
       -r."amount_minor", COALESCE(r."completed_at", r."decided_at", r."requested_at"), r."order_id", p."id",
       r."id", 'refund:' || r."id", r."approved_by_staff_id"
FROM "refund" r
JOIN "payment" p ON p."id" = r."payment_id" AND p."brand_id" = r."brand_id"
JOIN "customer_order" o ON o."id" = r."order_id" AND o."brand_id" = r."brand_id"
WHERE r."status" = 'COMPLETED' AND r."amount_minor" > 0;

SELECT set_config('app.platform', '', false);
