-- "Is this the guest's first order?" (D9-08). The index of 20261218100000 was on lower("contact_email"),
-- but lower() is not leakproof, so under row-level security PostgreSQL may not use it and every lookup
-- read the brand's orders. Emails are saved in lower case (packages/validation), so the plain column
-- gives the same answer and its index can be used.
CREATE INDEX "customer_order_first_by_guest_email_idx"
  ON "customer_order" ("brand_id", "contact_email", "confirmed_at")
  WHERE "customer_id" IS NULL;
DROP INDEX "customer_order_first_by_guest_idx";
