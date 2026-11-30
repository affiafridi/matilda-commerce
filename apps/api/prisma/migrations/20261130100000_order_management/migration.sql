-- CreateEnum
CREATE TYPE "OrderSource" AS ENUM ('WEBSITE', 'WHATSAPP', 'PHONE', 'WALK_IN', 'MANUAL', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "ProductionStatus" AS ENUM ('QUEUED', 'ASSIGNED', 'IN_PREPARATION', 'QUALITY_CHECK', 'READY', 'REWORK', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DeliveryAssignmentStatus" AS ENUM ('ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "DocumentKind" AS ENUM ('INVOICE', 'RECEIPT', 'CREDIT_NOTE');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'IN_APP', 'WHATSAPP', 'SMS');

-- CreateEnum
CREATE TYPE "NotificationJobStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'DEAD');

-- DropIndex
DROP INDEX "order_line_order_id_position_key";

-- AlterTable
ALTER TABLE "customer_order" ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "cancelled_by_staff_id" UUID,
ADD COLUMN     "created_by_staff_id" UUID,
ADD COLUMN     "current_revision" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "production_ready_at" TIMESTAMPTZ,
ADD COLUMN     "production_started_at" TIMESTAMPTZ,
ADD COLUMN     "source" "OrderSource" NOT NULL DEFAULT 'WEBSITE';

-- AlterTable
ALTER TABLE "order_line" ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "order_promotion" ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "order_revision" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "staff_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "before_totals" JSONB NOT NULL,
    "after_totals" JSONB NOT NULL,
    "price_effect_minor" INTEGER NOT NULL,
    "overrides" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_revision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_note" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "internal" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_note_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_activity" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "ref_type" TEXT,
    "ref_id" UUID,
    "from_status" TEXT,
    "to_status" TEXT,
    "actor_staff_id" UUID,
    "actor_customer_id" UUID,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_activity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_policy" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "market_id" UUID,
    "production_min_paid_bps" INTEGER NOT NULL DEFAULT 0,
    "refund_second_approval_minor" INTEGER,
    "cancel_free_until" TEXT NOT NULL DEFAULT 'PRODUCTION_STARTED',
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "order_policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_task" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "order_line_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "status" "ProductionStatus" NOT NULL DEFAULT 'QUEUED',
    "assignee_staff_id" UUID,
    "due_at" TIMESTAMPTZ NOT NULL,
    "instructions" TEXT,
    "started_at" TIMESTAMPTZ,
    "ready_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "production_task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_assignment" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "attempt" INTEGER NOT NULL,
    "rider_staff_id" UUID NOT NULL,
    "assigned_by_staff_id" UUID NOT NULL,
    "status" "DeliveryAssignmentStatus" NOT NULL DEFAULT 'ASSIGNED',
    "assigned_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "out_for_delivery_at" TIMESTAMPTZ,
    "finished_at" TIMESTAMPTZ,
    "failure_reason" TEXT,
    "proof_note" TEXT,
    "proof_media_id" UUID,

    CONSTRAINT "delivery_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refund" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'REQUESTED',
    "reason" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "requested_by_staff_id" UUID NOT NULL,
    "requested_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_by_staff_id" UUID,
    "second_approved_by_staff_id" UUID,
    "decided_at" TIMESTAMPTZ,
    "rejection_reason" TEXT,
    "payment_config_version" INTEGER NOT NULL,
    "provider_reference" TEXT,
    "failure_reason" TEXT,
    "completed_at" TIMESTAMPTZ,

    CONSTRAINT "refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_document" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "market_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "refund_id" UUID,
    "kind" "DocumentKind" NOT NULL,
    "number" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "language" TEXT NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "totals" JSONB NOT NULL,
    "lines" JSONB NOT NULL,
    "seller" JSONB NOT NULL,
    "buyer" JSONB NOT NULL,
    "content_hash" TEXT NOT NULL,
    "file_key" TEXT,
    "issued_by_staff_id" UUID,
    "issued_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_counter" (
    "brand_id" UUID NOT NULL,
    "market_id" UUID NOT NULL,
    "kind" "DocumentKind" NOT NULL,
    "year" INTEGER NOT NULL,
    "next" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "document_counter_pkey" PRIMARY KEY ("brand_id","market_id","kind","year")
);

-- CreateTable
CREATE TABLE "notification_template" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "market_id" UUID,
    "event" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "language" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_staff_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_job" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "order_id" UUID,
    "customer_id" UUID,
    "recipient_staff_id" UUID,
    "recipient" TEXT,
    "template_id" UUID,
    "template_version" INTEGER,
    "language" TEXT,
    "variables" JSONB NOT NULL DEFAULT '{}',
    "status" "NotificationJobStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "provider_reference" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "read_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ,

    CONSTRAINT "notification_job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_notification_preference" (
    "brand_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "customer_notification_preference_pkey" PRIMARY KEY ("customer_id","channel")
);

-- CreateTable
CREATE TABLE "customer_note" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_note_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "order_revision_order_id_brand_id_idx" ON "order_revision"("order_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_revision_order_id_revision_key" ON "order_revision"("order_id", "revision");

-- CreateIndex
CREATE INDEX "order_note_order_id_created_at_idx" ON "order_note"("order_id", "created_at");

-- CreateIndex
CREATE INDEX "order_note_order_id_brand_id_idx" ON "order_note"("order_id", "brand_id");

-- CreateIndex
CREATE INDEX "order_activity_order_id_created_at_idx" ON "order_activity"("order_id", "created_at");

-- CreateIndex
CREATE INDEX "order_activity_order_id_brand_id_idx" ON "order_activity"("order_id", "brand_id");

-- CreateIndex
CREATE INDEX "order_policy_market_id_brand_id_idx" ON "order_policy"("market_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_policy_brand_id_market_id_key" ON "order_policy"("brand_id", "market_id");

-- CreateIndex
CREATE INDEX "production_task_order_id_brand_id_idx" ON "production_task"("order_id", "brand_id");

-- CreateIndex
CREATE INDEX "production_task_order_line_id_brand_id_idx" ON "production_task"("order_line_id", "brand_id");

-- CreateIndex
CREATE INDEX "production_task_branch_id_status_due_at_idx" ON "production_task"("branch_id", "status", "due_at");

-- CreateIndex
CREATE INDEX "production_task_assignee_staff_id_status_idx" ON "production_task"("assignee_staff_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "production_task_id_brand_id_key" ON "production_task"("id", "brand_id");

-- CreateIndex
CREATE INDEX "delivery_assignment_order_id_brand_id_idx" ON "delivery_assignment"("order_id", "brand_id");

-- CreateIndex
CREATE INDEX "delivery_assignment_rider_staff_id_status_idx" ON "delivery_assignment"("rider_staff_id", "status");

-- CreateIndex
CREATE INDEX "delivery_assignment_branch_id_status_idx" ON "delivery_assignment"("branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_assignment_order_id_attempt_key" ON "delivery_assignment"("order_id", "attempt");

-- CreateIndex
CREATE INDEX "refund_order_id_brand_id_idx" ON "refund"("order_id", "brand_id");

-- CreateIndex
CREATE INDEX "refund_payment_id_brand_id_idx" ON "refund"("payment_id", "brand_id");

-- CreateIndex
CREATE INDEX "refund_brand_id_status_requested_at_idx" ON "refund"("brand_id", "status", "requested_at");

-- CreateIndex
CREATE UNIQUE INDEX "refund_id_brand_id_key" ON "refund"("id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "refund_brand_id_idempotency_key_key" ON "refund"("brand_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "order_document_order_id_brand_id_idx" ON "order_document"("order_id", "brand_id");

-- CreateIndex
CREATE INDEX "order_document_market_id_brand_id_idx" ON "order_document"("market_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_document_brand_id_kind_number_key" ON "order_document"("brand_id", "kind", "number");

-- CreateIndex
CREATE INDEX "notification_template_market_id_brand_id_idx" ON "notification_template"("market_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_template_id_brand_id_key" ON "notification_template"("id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_template_brand_id_market_id_event_channel_lang_key" ON "notification_template"("brand_id", "market_id", "event", "channel", "language", "version");

-- CreateIndex
CREATE INDEX "notification_job_status_next_attempt_at_idx" ON "notification_job"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "notification_job_customer_id_brand_id_created_at_idx" ON "notification_job"("customer_id", "brand_id", "created_at");

-- CreateIndex
CREATE INDEX "notification_job_order_id_brand_id_idx" ON "notification_job"("order_id", "brand_id");

-- CreateIndex
CREATE INDEX "notification_job_recipient_staff_id_read_at_idx" ON "notification_job"("recipient_staff_id", "read_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_job_brand_id_idempotency_key_key" ON "notification_job"("brand_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "customer_notification_preference_customer_id_brand_id_idx" ON "customer_notification_preference"("customer_id", "brand_id");

-- CreateIndex
CREATE INDEX "customer_note_customer_id_created_at_idx" ON "customer_note"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "customer_note_customer_id_brand_id_idx" ON "customer_note"("customer_id", "brand_id");

-- CreateIndex
CREATE INDEX "customer_order_brand_id_source_created_at_idx" ON "customer_order"("brand_id", "source", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "order_line_id_brand_id_key" ON "order_line"("id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_line_order_id_revision_position_key" ON "order_line"("order_id", "revision", "position");

-- AddForeignKey
ALTER TABLE "order_revision" ADD CONSTRAINT "order_revision_order_id_brand_id_fkey" FOREIGN KEY ("order_id", "brand_id") REFERENCES "customer_order"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_note" ADD CONSTRAINT "order_note_order_id_brand_id_fkey" FOREIGN KEY ("order_id", "brand_id") REFERENCES "customer_order"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_activity" ADD CONSTRAINT "order_activity_order_id_brand_id_fkey" FOREIGN KEY ("order_id", "brand_id") REFERENCES "customer_order"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_policy" ADD CONSTRAINT "order_policy_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_task" ADD CONSTRAINT "production_task_order_id_brand_id_fkey" FOREIGN KEY ("order_id", "brand_id") REFERENCES "customer_order"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_task" ADD CONSTRAINT "production_task_order_line_id_brand_id_fkey" FOREIGN KEY ("order_line_id", "brand_id") REFERENCES "order_line"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_assignment" ADD CONSTRAINT "delivery_assignment_order_id_brand_id_fkey" FOREIGN KEY ("order_id", "brand_id") REFERENCES "customer_order"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_assignment" ADD CONSTRAINT "delivery_assignment_proof_media_id_brand_id_fkey" FOREIGN KEY ("proof_media_id", "brand_id") REFERENCES "media_asset"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund" ADD CONSTRAINT "refund_order_id_brand_id_fkey" FOREIGN KEY ("order_id", "brand_id") REFERENCES "customer_order"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund" ADD CONSTRAINT "refund_payment_id_brand_id_fkey" FOREIGN KEY ("payment_id", "brand_id") REFERENCES "payment"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_document" ADD CONSTRAINT "order_document_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_document" ADD CONSTRAINT "order_document_order_id_brand_id_fkey" FOREIGN KEY ("order_id", "brand_id") REFERENCES "customer_order"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_document" ADD CONSTRAINT "order_document_refund_id_brand_id_fkey" FOREIGN KEY ("refund_id", "brand_id") REFERENCES "refund"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_counter" ADD CONSTRAINT "document_counter_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_template" ADD CONSTRAINT "notification_template_market_id_brand_id_fkey" FOREIGN KEY ("market_id", "brand_id") REFERENCES "market"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_job" ADD CONSTRAINT "notification_job_order_id_brand_id_fkey" FOREIGN KEY ("order_id", "brand_id") REFERENCES "customer_order"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_job" ADD CONSTRAINT "notification_job_customer_id_brand_id_fkey" FOREIGN KEY ("customer_id", "brand_id") REFERENCES "customer"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_job" ADD CONSTRAINT "notification_job_template_id_brand_id_fkey" FOREIGN KEY ("template_id", "brand_id") REFERENCES "notification_template"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_notification_preference" ADD CONSTRAINT "customer_notification_preference_customer_id_brand_id_fkey" FOREIGN KEY ("customer_id", "brand_id") REFERENCES "customer"("id", "brand_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_note" ADD CONSTRAINT "customer_note_customer_id_brand_id_fkey" FOREIGN KEY ("customer_id", "brand_id") REFERENCES "customer"("id", "brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ===============================================================================================
-- Hand-written part (docs/PHASE-6-SCHEMA-DRAFT.md): checks, partial indexes, state machines,
-- amendment path, production, delivery, refund, document and notification safeguards, and RLS.
-- ===============================================================================================

-- Checks ---------------------------------------------------------------------------------------
ALTER TABLE "customer_order"
  ADD CONSTRAINT "customer_order_revision_check" CHECK ("current_revision" >= 1),
  ADD CONSTRAINT "customer_order_cancel_reason_check" CHECK (
    "status" <> 'CANCELLED' OR "cancelled_by_staff_id" IS NULL OR char_length(btrim(COALESCE("cancel_reason", ''))) >= 3);
ALTER TABLE "order_line" ADD CONSTRAINT "order_line_revision_check" CHECK ("revision" >= 1);
ALTER TABLE "order_promotion" ADD CONSTRAINT "order_promotion_revision_check" CHECK ("revision" >= 1);
ALTER TABLE "order_revision"
  ADD CONSTRAINT "order_revision_number_check" CHECK ("revision" >= 2),
  ADD CONSTRAINT "order_revision_reason_check" CHECK (char_length(btrim("reason")) >= 3),
  ADD CONSTRAINT "order_revision_effect_check" CHECK (
    ("after_totals" ->> 'totalMinor')::integer - ("before_totals" ->> 'totalMinor')::integer = "price_effect_minor");
ALTER TABLE "order_note" ADD CONSTRAINT "order_note_body_check" CHECK (char_length(btrim("body")) BETWEEN 1 AND 2000);
ALTER TABLE "customer_note" ADD CONSTRAINT "customer_note_body_check" CHECK (char_length(btrim("body")) BETWEEN 1 AND 2000);
ALTER TABLE "order_activity" ADD CONSTRAINT "order_activity_kind_check" CHECK (
  "kind" IN ('NOTE', 'REVISION', 'ASSIGNMENT', 'PRODUCTION_STATUS', 'DELIVERY_STATUS', 'REFUND_STATUS', 'DOCUMENT', 'NOTIFICATION'));
ALTER TABLE "order_policy"
  ADD CONSTRAINT "order_policy_paid_check" CHECK ("production_min_paid_bps" BETWEEN 0 AND 10000),
  ADD CONSTRAINT "order_policy_refund_check" CHECK ("refund_second_approval_minor" IS NULL OR "refund_second_approval_minor" > 0),
  ADD CONSTRAINT "order_policy_cancel_check" CHECK ("cancel_free_until" IN ('ORDER_CONFIRMED', 'PRODUCTION_STARTED'));
CREATE UNIQUE INDEX "order_policy_brand_default" ON "order_policy"("brand_id") WHERE "market_id" IS NULL;

ALTER TABLE "delivery_assignment"
  ADD CONSTRAINT "delivery_assignment_attempt_check" CHECK ("attempt" >= 1),
  ADD CONSTRAINT "delivery_assignment_finished_check" CHECK (
    "status" NOT IN ('DELIVERED', 'FAILED', 'CANCELLED') OR "finished_at" IS NOT NULL),
  ADD CONSTRAINT "delivery_assignment_out_check" CHECK (
    "status" NOT IN ('OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED') OR "out_for_delivery_at" IS NOT NULL),
  ADD CONSTRAINT "delivery_assignment_failure_check" CHECK (
    "status" <> 'FAILED' OR char_length(btrim(COALESCE("failure_reason", ''))) >= 3);
CREATE UNIQUE INDEX "delivery_assignment_one_open" ON "delivery_assignment"("order_id")
  WHERE "status" IN ('ASSIGNED', 'OUT_FOR_DELIVERY');
CREATE UNIQUE INDEX "production_task_one_live_per_line" ON "production_task"("order_line_id")
  WHERE "status" <> 'CANCELLED';

ALTER TABLE "refund"
  ADD CONSTRAINT "refund_amount_check" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "refund_reason_check" CHECK (char_length(btrim("reason")) >= 3),
  ADD CONSTRAINT "refund_version_check" CHECK ("payment_config_version" >= 1),
  ADD CONSTRAINT "refund_approver_check" CHECK (
    ("approved_by_staff_id" IS NULL OR "approved_by_staff_id" <> "requested_by_staff_id")
    AND ("second_approved_by_staff_id" IS NULL OR ("second_approved_by_staff_id" <> "requested_by_staff_id"
         AND "second_approved_by_staff_id" IS DISTINCT FROM "approved_by_staff_id"))),
  ADD CONSTRAINT "refund_decision_check" CHECK (
    ("status" NOT IN ('APPROVED', 'PROCESSING', 'COMPLETED') OR ("approved_by_staff_id" IS NOT NULL AND "decided_at" IS NOT NULL))
    AND ("status" <> 'REJECTED' OR char_length(btrim(COALESCE("rejection_reason", ''))) >= 3)
    AND ("status" <> 'COMPLETED' OR "completed_at" IS NOT NULL)
    AND ("status" <> 'FAILED' OR "failure_reason" IS NOT NULL));

ALTER TABLE "order_document"
  ADD CONSTRAINT "order_document_year_check" CHECK ("year" BETWEEN 2000 AND 2200),
  ADD CONSTRAINT "order_document_number_check" CHECK ("number" ~ '^(INV|RCT|CRN)-[A-Z0-9]{2,8}-[0-9]{4}-[0-9]{6,}$'),
  ADD CONSTRAINT "order_document_hash_check" CHECK (char_length("content_hash") = 64),
  ADD CONSTRAINT "order_document_credit_check" CHECK (("kind" = 'CREDIT_NOTE') = ("refund_id" IS NOT NULL));
CREATE UNIQUE INDEX "order_document_one_invoice" ON "order_document"("order_id") WHERE "kind" = 'INVOICE';
ALTER TABLE "document_counter" ADD CONSTRAINT "document_counter_next_check" CHECK ("next" >= 1);

ALTER TABLE "notification_template"
  ADD CONSTRAINT "notification_template_event_check" CHECK ("event" ~ '^[A-Z][A-Z_]{2,48}$'),
  ADD CONSTRAINT "notification_template_version_check" CHECK ("version" >= 1);
CREATE UNIQUE INDEX "notification_template_one_active" ON "notification_template"
  ("brand_id", COALESCE("market_id", '00000000-0000-0000-0000-000000000000'::uuid), "event", "channel", "language")
  WHERE "status" = 'ACTIVE';
ALTER TABLE "notification_job"
  ADD CONSTRAINT "notification_job_event_check" CHECK ("event" ~ '^[A-Z][A-Z_]{2,48}$'),
  ADD CONSTRAINT "notification_job_attempts_check" CHECK ("attempts" >= 0),
  ADD CONSTRAINT "notification_job_in_app_check" CHECK ("channel" <> 'IN_APP' OR "recipient" IS NULL),
  ADD CONSTRAINT "notification_job_sent_check" CHECK ("status" <> 'SENT' OR "sent_at" IS NOT NULL);

-- State machines of the new tables (mirrors @matilda/validation orders.ts) ----------------------
CREATE FUNCTION ordermgmt_transition_ok(machine text, from_state text, to_state text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT to_state = ANY (COALESCE(CASE machine
    WHEN 'production' THEN CASE from_state
      WHEN 'QUEUED' THEN ARRAY['ASSIGNED', 'IN_PREPARATION', 'CANCELLED']
      WHEN 'ASSIGNED' THEN ARRAY['QUEUED', 'IN_PREPARATION', 'CANCELLED']
      WHEN 'IN_PREPARATION' THEN ARRAY['QUALITY_CHECK', 'READY', 'CANCELLED']
      WHEN 'QUALITY_CHECK' THEN ARRAY['READY', 'REWORK', 'CANCELLED']
      WHEN 'READY' THEN ARRAY['REWORK', 'CANCELLED']
      WHEN 'REWORK' THEN ARRAY['IN_PREPARATION', 'CANCELLED']
    END
    WHEN 'delivery' THEN CASE from_state
      WHEN 'ASSIGNED' THEN ARRAY['OUT_FOR_DELIVERY', 'CANCELLED']
      WHEN 'OUT_FOR_DELIVERY' THEN ARRAY['DELIVERED', 'FAILED']
    END
    WHEN 'refund' THEN CASE from_state
      WHEN 'REQUESTED' THEN ARRAY['APPROVED', 'REJECTED']
      WHEN 'APPROVED' THEN ARRAY['PROCESSING']
      WHEN 'PROCESSING' THEN ARRAY['COMPLETED', 'FAILED']
      WHEN 'FAILED' THEN ARRAY['PROCESSING']
    END
    WHEN 'notification' THEN CASE from_state
      WHEN 'PENDING' THEN ARRAY['SENDING']
      WHEN 'SENDING' THEN ARRAY['SENT', 'FAILED']
      WHEN 'FAILED' THEN ARRAY['SENDING', 'DEAD']
    END
  END, ARRAY[]::text[]))
$$;

CREATE FUNCTION ordermgmt_assert_transition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_v text := to_jsonb(OLD) ->> 'status'; new_v text := to_jsonb(NEW) ->> 'status';
BEGIN
  IF old_v IS DISTINCT FROM new_v AND NOT ordermgmt_transition_ok(TG_ARGV[0], old_v, new_v) THEN
    RAISE EXCEPTION 'A % cannot change from % to %', TG_ARGV[0], old_v, new_v USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "production_task_status_transition" BEFORE UPDATE OF "status" ON "production_task"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_assert_transition('production');
CREATE TRIGGER "delivery_assignment_status_transition" BEFORE UPDATE OF "status" ON "delivery_assignment"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_assert_transition('delivery');
CREATE TRIGGER "refund_status_transition" BEFORE UPDATE OF "status" ON "refund"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_assert_transition('refund');
CREATE TRIGGER "notification_job_status_transition" BEFORE UPDATE OF "status" ON "notification_job"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_assert_transition('notification');

-- Append-only tables and tables whose rows are never deleted ---------------------------------------
CREATE TRIGGER "order_revision_no_row_change" BEFORE UPDATE OR DELETE ON "order_revision"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_row_change();
CREATE TRIGGER "order_note_no_row_change" BEFORE UPDATE OR DELETE ON "order_note"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_row_change();
CREATE TRIGGER "order_activity_no_row_change" BEFORE UPDATE OR DELETE ON "order_activity"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_row_change();
CREATE TRIGGER "customer_note_no_row_change" BEFORE UPDATE OR DELETE ON "customer_note"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_row_change();
REVOKE UPDATE, DELETE ON "order_revision", "order_note", "order_activity", "customer_note" FROM matilda_app;

CREATE TRIGGER "production_task_no_delete" BEFORE DELETE ON "production_task"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_delete();
CREATE TRIGGER "delivery_assignment_no_delete" BEFORE DELETE ON "delivery_assignment"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_delete();
CREATE TRIGGER "refund_no_delete" BEFORE DELETE ON "refund"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_delete();
CREATE TRIGGER "order_document_no_delete" BEFORE DELETE ON "order_document"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_delete();
CREATE TRIGGER "notification_job_no_delete" BEFORE DELETE ON "notification_job"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_delete();
CREATE TRIGGER "notification_template_no_delete" BEFORE DELETE ON "notification_template"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_delete();
CREATE TRIGGER "order_policy_no_delete" BEFORE DELETE ON "order_policy"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_delete();
CREATE TRIGGER "document_counter_no_delete" BEFORE DELETE ON "document_counter"
  FOR EACH ROW EXECUTE FUNCTION commerce_forbid_delete();
REVOKE DELETE ON "production_task", "delivery_assignment", "refund", "order_document", "notification_job",
  "notification_template", "order_policy", "document_counter", "customer_notification_preference" FROM matilda_app;

-- Templates are versions: only deactivated, never edited ---------------------------------------------
CREATE FUNCTION ordermgmt_freeze_template() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status') THEN
    RAISE EXCEPTION 'A notification template version cannot be edited; add a new version' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "notification_template_frozen" BEFORE UPDATE ON "notification_template"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_freeze_template();

-- Branch must serve the brand ----------------------------------------------------------------------
CREATE TRIGGER "production_task_branch_serves_brand" BEFORE INSERT OR UPDATE OF "branch_id" ON "production_task"
  FOR EACH ROW EXECUTE FUNCTION delivery_assert_branch_serves_brand('branch_id');
CREATE TRIGGER "delivery_assignment_branch_serves_brand" BEFORE INSERT OR UPDATE OF "branch_id" ON "delivery_assignment"
  FOR EACH ROW EXECUTE FUNCTION delivery_assert_branch_serves_brand('branch_id');

-- Order amendments: the controlled path through the freeze (D6-04, D6-16) -----------------------------
-- A service sets app.order_amendment_id to the id of an order_revision row it has just inserted, adds the
-- new revision's lines and promotions, then updates the header. Everything else stays frozen.
CREATE OR REPLACE FUNCTION commerce_assert_order_is_draft() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o record; amendment uuid := NULLIF(current_setting('app.order_amendment_id', true), '')::uuid;
BEGIN
  SELECT "status", "current_revision" INTO o FROM "customer_order" WHERE "id" = NEW."order_id";
  IF o."status" = 'DRAFT' THEN
    IF NEW."revision" <> 1 THEN
      RAISE EXCEPTION 'A draft order has only its first revision' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF amendment IS NOT NULL AND NEW."revision" = o."current_revision" + 1 AND EXISTS (
       SELECT 1 FROM "order_revision" WHERE "id" = amendment AND "order_id" = NEW."order_id" AND "revision" = NEW."revision") THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Lines and promotions can only be added to a draft order or by an amendment' USING ERRCODE = '23514';
END $$;

CREATE OR REPLACE FUNCTION commerce_freeze_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  open_keys text[] := ARRAY['status', 'payment_status', 'fulfillment_status', 'branch_id', 'confirmed_at', 'cancelled_at',
    'updated_at', 'payment_config_version', 'payment_provider', 'payment_method', 'customer_id',
    'production_started_at', 'production_ready_at', 'cancel_reason', 'cancelled_by_staff_id'];
  amend_keys text[] := ARRAY['contact_name', 'contact_email', 'contact_phone', 'recipient_name', 'recipient_phone',
    'delivery_address', 'billing_address', 'delivery_area_id', 'zone_id', 'delivery_method_id', 'delivery_method_kind',
    'delivery_date', 'slot_id', 'slot_start', 'slot_end', 'gift_message', 'anonymous_gift', 'instructions', 'coupon_code',
    'subtotal_minor', 'discount_minor', 'delivery_fee_minor', 'tax_minor', 'total_minor', 'tax_inclusive', 'current_revision'];
  amendment uuid := NULLIF(current_setting('app.order_amendment_id', true), '')::uuid;
  rev record;
BEGIN
  IF OLD."status" = 'DRAFT' THEN
    IF NEW."status" <> 'DRAFT' THEN
      IF NOT EXISTS (SELECT 1 FROM "order_line" WHERE "order_id" = NEW."id" AND "revision" = NEW."current_revision") THEN
        RAISE EXCEPTION 'An order needs at least one line' USING ERRCODE = '23514';
      END IF;
      IF NEW."subtotal_minor" <> (SELECT COALESCE(sum("unit_minor"::bigint * "quantity"), 0) FROM "order_line"
                                  WHERE "order_id" = NEW."id" AND "revision" = NEW."current_revision") THEN
        RAISE EXCEPTION 'The order subtotal does not match its lines' USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."current_revision" <> OLD."current_revision" THEN
    IF amendment IS NULL OR NEW."current_revision" <> OLD."current_revision" + 1 THEN
      RAISE EXCEPTION 'An order revision can only be added by an amendment' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO rev FROM "order_revision" WHERE "id" = amendment AND "order_id" = NEW."id" AND "revision" = NEW."current_revision";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'There is no recorded amendment for this revision' USING ERRCODE = '23514';
    END IF;
    IF OLD."production_started_at" IS NOT NULL OR OLD."status" NOT IN ('PENDING_PAYMENT', 'CONFIRMED', 'ON_HOLD') THEN
      RAISE EXCEPTION 'This order can no longer be amended' USING ERRCODE = '23514';
    END IF;
    IF NEW."subtotal_minor" <> (rev."after_totals" ->> 'subtotalMinor')::integer
       OR NEW."discount_minor" <> (rev."after_totals" ->> 'discountMinor')::integer
       OR NEW."delivery_fee_minor" <> (rev."after_totals" ->> 'deliveryFeeMinor')::integer
       OR NEW."tax_minor" <> (rev."after_totals" ->> 'taxMinor')::integer
       OR NEW."total_minor" <> (rev."after_totals" ->> 'totalMinor')::integer THEN
      RAISE EXCEPTION 'The order totals do not match the amendment' USING ERRCODE = '23514';
    END IF;
    IF NEW."subtotal_minor" <> (SELECT COALESCE(sum("unit_minor"::bigint * "quantity"), 0) FROM "order_line"
                                WHERE "order_id" = NEW."id" AND "revision" = NEW."current_revision") THEN
      RAISE EXCEPTION 'The order subtotal does not match its lines' USING ERRCODE = '23514';
    END IF;
    IF (to_jsonb(NEW) - open_keys - amend_keys) IS DISTINCT FROM (to_jsonb(OLD) - open_keys - amend_keys) THEN
      RAISE EXCEPTION 'An amendment cannot change those fields' USING ERRCODE = '23514';
    END IF;
  ELSIF (to_jsonb(NEW) - open_keys) IS DISTINCT FROM (to_jsonb(OLD) - open_keys) THEN
    RAISE EXCEPTION 'An order is frozen once placed' USING ERRCODE = '23514';
  END IF;
  IF NEW."customer_id" IS DISTINCT FROM OLD."customer_id" AND OLD."customer_id" IS NOT NULL THEN
    RAISE EXCEPTION 'An order cannot move to another customer' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

-- Production ---------------------------------------------------------------------------------------
-- The share of the total that must be paid before preparation starts (D6-09). Cash on delivery and
-- paid orders always qualify. A market policy overrides the brand default; with none, nothing is needed.
CREATE FUNCTION ordermgmt_production_may_start(p_order uuid) RETURNS boolean LANGUAGE plpgsql STABLE AS $$
DECLARE o record; bps integer; paid bigint;
BEGIN
  SELECT "brand_id", "market_id", "total_minor", "payment_status" INTO o FROM "customer_order" WHERE "id" = p_order;
  IF o."payment_status" IN ('PAID', 'COD_PENDING', 'PARTIALLY_REFUNDED') THEN
    RETURN true;
  END IF;
  SELECT "production_min_paid_bps" INTO bps FROM "order_policy"
   WHERE "brand_id" = o."brand_id" AND "status" = 'ACTIVE' AND ("market_id" = o."market_id" OR "market_id" IS NULL)
   ORDER BY ("market_id" IS NULL) ASC LIMIT 1;
  IF COALESCE(bps, 0) = 0 THEN
    RETURN true;
  END IF;
  SELECT COALESCE("paid_minor", 0) INTO paid FROM "payment" WHERE "order_id" = p_order;
  RETURN COALESCE(paid, 0)::numeric * 10000 >= o."total_minor"::numeric * bps;
END $$;

CREATE FUNCTION ordermgmt_assert_task_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o record; l record;
BEGIN
  SELECT "status", "branch_id", "current_revision" INTO o FROM "customer_order" WHERE "id" = NEW."order_id";
  SELECT "order_id", "revision", "kind" INTO l FROM "order_line" WHERE "id" = NEW."order_line_id";
  IF NEW."status" <> 'QUEUED' THEN
    RAISE EXCEPTION 'A production task starts queued' USING ERRCODE = '23514';
  END IF;
  IF o."status" NOT IN ('CONFIRMED', 'IN_PROGRESS') THEN
    RAISE EXCEPTION 'Production tasks are created for a confirmed order' USING ERRCODE = '23514';
  END IF;
  IF l."order_id" <> NEW."order_id" OR l."revision" <> o."current_revision" OR l."kind" <> 'PRODUCT' THEN
    RAISE EXCEPTION 'A task belongs to a product line of the current revision of its order' USING ERRCODE = '23514';
  END IF;
  IF o."branch_id" IS DISTINCT FROM NEW."branch_id" THEN
    RAISE EXCEPTION 'A task is made at the branch that fulfils the order' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "production_task_insert_check" BEFORE INSERT ON "production_task"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_assert_task_insert();

CREATE FUNCTION ordermgmt_assert_task_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."order_id" <> OLD."order_id" OR NEW."order_line_id" <> OLD."order_line_id" OR NEW."branch_id" <> OLD."branch_id"
     OR NEW."instructions" IS DISTINCT FROM OLD."instructions" OR NEW."brand_id" <> OLD."brand_id" THEN
    RAISE EXCEPTION 'A production task keeps its order, line, branch and instructions' USING ERRCODE = '23514';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" AND OLD."status" IN ('QUEUED', 'ASSIGNED')
     AND NEW."status" IN ('IN_PREPARATION') AND NOT ordermgmt_production_may_start(NEW."order_id") THEN
    RAISE EXCEPTION 'The order has not been paid enough for production to start' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "production_task_update_check" BEFORE UPDATE ON "production_task"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_assert_task_update();

-- Keeps the order's production times in step with its tasks.
CREATE FUNCTION ordermgmt_sync_order_production() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE live integer; ready integer; started timestamptz; done timestamptz;
BEGIN
  SELECT "production_started_at", "production_ready_at" INTO started, done FROM "customer_order" WHERE "id" = NEW."order_id";
  IF started IS NULL AND NEW."status" IN ('IN_PREPARATION', 'QUALITY_CHECK', 'READY', 'REWORK') THEN
    UPDATE "customer_order" SET "production_started_at" = now() WHERE "id" = NEW."order_id";
  END IF;
  SELECT count(*), count(*) FILTER (WHERE "status" = 'READY') INTO live, ready
    FROM "production_task" WHERE "order_id" = NEW."order_id" AND "status" <> 'CANCELLED';
  IF live > 0 AND live = ready AND done IS NULL THEN
    UPDATE "customer_order" SET "production_ready_at" = now() WHERE "id" = NEW."order_id";
  ELSIF done IS NOT NULL AND (live = 0 OR live <> ready) THEN
    UPDATE "customer_order" SET "production_ready_at" = NULL WHERE "id" = NEW."order_id";
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER "production_task_sync_order" AFTER INSERT OR UPDATE OF "status" ON "production_task"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_sync_order_production();

-- Delivery assignments -----------------------------------------------------------------------------
CREATE FUNCTION ordermgmt_assert_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT "status", "branch_id" INTO o FROM "customer_order" WHERE "id" = NEW."order_id";
    IF o."status" NOT IN ('CONFIRMED', 'IN_PROGRESS') THEN
      RAISE EXCEPTION 'Only a confirmed order can be assigned for delivery' USING ERRCODE = '23514';
    END IF;
    IF o."branch_id" IS DISTINCT FROM NEW."branch_id" THEN
      RAISE EXCEPTION 'A delivery is assigned at the branch that fulfils the order' USING ERRCODE = '23514';
    END IF;
    IF NEW."status" <> 'ASSIGNED' THEN
      RAISE EXCEPTION 'A delivery assignment starts as assigned' USING ERRCODE = '23514';
    END IF;
    IF NEW."attempt" <> (SELECT COALESCE(max("attempt"), 0) + 1 FROM "delivery_assignment" WHERE "order_id" = NEW."order_id") THEN
      RAISE EXCEPTION 'Delivery attempts are numbered in order' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."order_id" <> OLD."order_id" OR NEW."branch_id" <> OLD."branch_id" OR NEW."attempt" <> OLD."attempt"
     OR NEW."assigned_by_staff_id" <> OLD."assigned_by_staff_id" OR NEW."brand_id" <> OLD."brand_id" THEN
    RAISE EXCEPTION 'A delivery assignment keeps its order, branch and attempt number' USING ERRCODE = '23514';
  END IF;
  IF NEW."rider_staff_id" <> OLD."rider_staff_id" AND OLD."status" <> 'ASSIGNED' THEN
    RAISE EXCEPTION 'The rider can only change before the delivery goes out' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "delivery_assignment_check" BEFORE INSERT OR UPDATE ON "delivery_assignment"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_assert_assignment();

-- Refunds -------------------------------------------------------------------------------------------
-- Never more than was paid: the payment row is locked, and money already refunded plus refunds still
-- open (requested, approved, processing or failed and retryable) plus this one must not exceed what was paid.
CREATE FUNCTION ordermgmt_assert_refund_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record; reserved bigint;
BEGIN
  SELECT "order_id", "currency_code", "config_version", "paid_minor", "refunded_minor" INTO p
    FROM "payment" WHERE "id" = NEW."payment_id" FOR UPDATE;
  IF NOT FOUND OR p."order_id" <> NEW."order_id" THEN
    RAISE EXCEPTION 'The refund does not belong to the payment order' USING ERRCODE = '23514';
  END IF;
  IF p."currency_code" <> NEW."currency_code" THEN
    RAISE EXCEPTION 'The refund currency must match the payment' USING ERRCODE = '23514';
  END IF;
  IF NEW."payment_config_version" <> p."config_version" THEN
    RAISE EXCEPTION 'A refund uses the configuration version of the original payment' USING ERRCODE = '23514';
  END IF;
  IF NEW."status" <> 'REQUESTED' THEN
    RAISE EXCEPTION 'A refund starts as requested' USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(sum("amount_minor"), 0) INTO reserved FROM "refund"
   WHERE "payment_id" = NEW."payment_id" AND "status" IN ('REQUESTED', 'APPROVED', 'PROCESSING', 'FAILED');
  IF p."refunded_minor" + reserved + NEW."amount_minor" > p."paid_minor" THEN
    RAISE EXCEPTION 'Refunds cannot exceed the amount paid' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "refund_insert_check" BEFORE INSERT ON "refund"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_assert_refund_insert();

CREATE FUNCTION ordermgmt_assert_refund_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE threshold integer;
BEGIN
  IF NEW."order_id" <> OLD."order_id" OR NEW."payment_id" <> OLD."payment_id" OR NEW."amount_minor" <> OLD."amount_minor"
     OR NEW."currency_code" <> OLD."currency_code" OR NEW."requested_by_staff_id" <> OLD."requested_by_staff_id"
     OR NEW."idempotency_key" <> OLD."idempotency_key" OR NEW."payment_config_version" <> OLD."payment_config_version"
     OR NEW."brand_id" <> OLD."brand_id" THEN
    RAISE EXCEPTION 'A refund keeps its payment, amount, requester and configuration version' USING ERRCODE = '23514';
  END IF;
  IF NEW."status" = 'APPROVED' AND OLD."status" <> 'APPROVED' THEN
    SELECT p."refund_second_approval_minor" INTO threshold FROM "order_policy" p
      JOIN "customer_order" o ON o."id" = NEW."order_id"
     WHERE p."brand_id" = NEW."brand_id" AND p."status" = 'ACTIVE' AND (p."market_id" = o."market_id" OR p."market_id" IS NULL)
     ORDER BY (p."market_id" IS NULL) ASC LIMIT 1;
    IF threshold IS NOT NULL AND NEW."amount_minor" > threshold AND NEW."second_approved_by_staff_id" IS NULL THEN
      RAISE EXCEPTION 'This refund needs a second approver' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "refund_update_check" BEFORE UPDATE ON "refund"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_assert_refund_update();

-- A completed refund is added to the payment's refunded total in the same transaction.
CREATE FUNCTION ordermgmt_apply_refund() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" = 'COMPLETED' AND OLD."status" <> 'COMPLETED' THEN
    UPDATE "payment" SET "refunded_minor" = "refunded_minor" + NEW."amount_minor" WHERE "id" = NEW."payment_id";
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER "refund_apply" AFTER UPDATE OF "status" ON "refund"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_apply_refund();

-- Documents ----------------------------------------------------------------------------------------
-- Numbers come from the counter inside the issuing transaction: a rollback gives the number back, so
-- there are no gaps, and the row lock on the counter serialises concurrent issues.
CREATE FUNCTION ordermgmt_issue_document_number(p_brand uuid, p_market uuid, p_kind "DocumentKind", p_year integer)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE n integer; v_prefix text; code text;
BEGIN
  INSERT INTO "document_counter" ("brand_id", "market_id", "kind", "year", "next") VALUES (p_brand, p_market, p_kind, p_year, 2)
  ON CONFLICT ("brand_id", "market_id", "kind", "year") DO UPDATE SET "next" = "document_counter"."next" + 1
  RETURNING "next" - 1 INTO n;
  SELECT oc."prefix" INTO v_prefix FROM "order_counter" oc WHERE oc."brand_id" = p_brand;
  IF v_prefix IS NULL THEN
    v_prefix := 'ORD';
  END IF;
  code := CASE p_kind WHEN 'INVOICE' THEN 'INV' WHEN 'RECEIPT' THEN 'RCT' ELSE 'CRN' END;
  RETURN format('%s-%s-%s-%s', code, v_prefix, p_year, lpad(n::text, 6, '0'));
END $$;

CREATE FUNCTION ordermgmt_assert_document() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o record; r record;
BEGIN
  SELECT "market_id", "currency_code", "total_minor", "status" INTO o FROM "customer_order" WHERE "id" = NEW."order_id";
  IF o."market_id" <> NEW."market_id" OR o."currency_code" <> NEW."currency_code" THEN
    RAISE EXCEPTION 'A document uses the market and currency of its order' USING ERRCODE = '23514';
  END IF;
  IF o."status" = 'DRAFT' THEN
    RAISE EXCEPTION 'A draft order has no documents' USING ERRCODE = '23514';
  END IF;
  IF NEW."kind" = 'INVOICE' AND (NEW."totals" ->> 'totalMinor')::integer <> o."total_minor" THEN
    RAISE EXCEPTION 'The invoice total must equal the order total' USING ERRCODE = '23514';
  END IF;
  IF NEW."kind" = 'CREDIT_NOTE' THEN
    SELECT "order_id", "amount_minor", "status" INTO r FROM "refund" WHERE "id" = NEW."refund_id";
    IF r."order_id" <> NEW."order_id" OR r."status" <> 'COMPLETED' OR (NEW."totals" ->> 'totalMinor')::integer <> r."amount_minor" THEN
      RAISE EXCEPTION 'A credit note matches a completed refund of the same order and amount' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "order_document_insert_check" BEFORE INSERT ON "order_document"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_assert_document();

-- A document is never edited; only its stored file reference is set once.
CREATE FUNCTION ordermgmt_freeze_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."file_key" IS NOT NULL OR (to_jsonb(NEW) - 'file_key') IS DISTINCT FROM (to_jsonb(OLD) - 'file_key') THEN
    RAISE EXCEPTION 'An issued document cannot be changed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "order_document_frozen" BEFORE UPDATE ON "order_document"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_freeze_document();

-- Notification jobs ------------------------------------------------------------------------------------
-- The message identity never changes; the recipient and variables may only be cleared (retention) once
-- the job is finished.
CREATE FUNCTION ordermgmt_freeze_notification_job() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE keep text[] := ARRAY['status', 'attempts', 'next_attempt_at', 'last_error', 'provider_reference', 'sent_at', 'read_at',
    'recipient', 'variables'];
BEGIN
  IF (to_jsonb(NEW) - keep) IS DISTINCT FROM (to_jsonb(OLD) - keep) THEN
    RAISE EXCEPTION 'A notification keeps its event, channel, recipient kind and template' USING ERRCODE = '23514';
  END IF;
  IF (NEW."recipient" IS DISTINCT FROM OLD."recipient" OR NEW."variables" IS DISTINCT FROM OLD."variables")
     AND NOT (OLD."status" IN ('SENT', 'DEAD') AND NEW."recipient" IS NULL AND NEW."variables" = '{}'::jsonb) THEN
    RAISE EXCEPTION 'The recipient and variables can only be cleared after the message is finished' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "notification_job_frozen" BEFORE UPDATE ON "notification_job"
  FOR EACH ROW EXECUTE FUNCTION ordermgmt_freeze_notification_job();

-- Row-level security on every new table (all 13 are brand-keyed) ----------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'order_revision', 'order_note', 'order_activity', 'order_policy', 'production_task', 'delivery_assignment',
    'refund', 'order_document', 'document_counter', 'notification_template', 'notification_job',
    'customer_notification_preference', 'customer_note']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING ("brand_id" = ANY (app_brand_ids()) OR app_is_platform()) WITH CHECK ("brand_id" = ANY (app_brand_ids()) OR app_is_platform())',
      t || '_scope', t);
  END LOOP;
END $$;
