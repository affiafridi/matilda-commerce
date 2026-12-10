
-- CreateTable
CREATE TABLE "email_settings" (
    "id" UUID NOT NULL,
    "brand_id" UUID,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "smtp_host" TEXT NOT NULL,
    "smtp_port" INTEGER NOT NULL,
    "smtp_secure" BOOLEAN NOT NULL DEFAULT false,
    "smtp_username" TEXT,
    "smtp_password_ciphertext" TEXT,
    "from_name" TEXT NOT NULL,
    "from_email" TEXT NOT NULL,
    "reply_to" TEXT,
    "logo_url" TEXT,
    "accent_color" TEXT,
    "footer_text" TEXT,
    "last_test_at" TIMESTAMPTZ,
    "last_test_ok" BOOLEAN,
    "last_test_error" TEXT,
    "updated_by_staff_id" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_alert_recipient" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_alert_recipient_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "staff_alert_recipient_brand_id_event_idx" ON "staff_alert_recipient"("brand_id", "event");

-- AddForeignKey
ALTER TABLE "email_settings" ADD CONSTRAINT "email_settings_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_alert_recipient" ADD CONSTRAINT "staff_alert_recipient_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One settings row per brand, and one platform default (no brand).
CREATE UNIQUE INDEX "email_settings_one_per_brand" ON "email_settings"
  (COALESCE("brand_id", '00000000-0000-0000-0000-000000000000'::uuid));
ALTER TABLE "email_settings"
  ADD CONSTRAINT "email_settings_port" CHECK ("smtp_port" BETWEEN 1 AND 65535),
  ADD CONSTRAINT "email_settings_accent" CHECK ("accent_color" IS NULL OR "accent_color" ~ '^#[0-9A-Fa-f]{6}$');
CREATE UNIQUE INDEX "staff_alert_recipient_unique" ON "staff_alert_recipient" ("brand_id", "event", lower("email"));

-- Row-level security: a brand sees its own rows; the platform row (no brand) is platform scope only.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['email_settings', 'staff_alert_recipient']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING ("brand_id" = ANY (app_brand_ids()) OR app_is_platform()) WITH CHECK ("brand_id" = ANY (app_brand_ids()) OR app_is_platform())',
      t || '_scope', t);
  END LOOP;
END $$;
