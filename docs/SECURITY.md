# Security

Production-grade practices throughout. Never commit secrets or production credentials. Never log passwords, payment secrets or unnecessary personal information.

## Authentication [Approved]

**Implemented for staff in Phase 2 step 2.6:** opaque server-side sessions (hashed token, HttpOnly SameSite=Lax cookie, `__Host-`/Secure outside development), Argon2id with optional pepper, mandatory TOTP with encrypted secrets and replay protection, hashed single-use recovery codes, lockout (5 failures, 15 minutes doubling to 24 h, per account and per IP+account, identical for unknown accounts), uniform login errors, step-up for sensitive permissions, Origin allow-list plus a per-session synchronizer CSRF token (stronger than double-submit because it is bound to the session and stored hashed), session revocation on password reset/change, hashed single-use expiring invite and reset tokens. Trade-offs: lockout lets someone lock a known account for 15 minutes; throttler counters are per instance until Redis; customer authentication follows in step 2.8.

- Separate staff and customer authentication and authorization policies.
- Password hashing: **Argon2id** (or another approved secure algorithm).
- **Staff two-factor authentication** (TOTP; recovery codes) — mandatory.
- Secure session management; HttpOnly, Secure, SameSite cookies where appropriate; session revocation; device/session list.
- Brute-force protection and rate limiting (Redis); account lockout/step-up policies.

## Authorization [Approved]

Permission-based guards on every protected API; brand/market/branch data-scope enforcement; ownership checks for customer data. **Store-level data isolation** at application and database level ([DATABASE](DATABASE.md)). Additional authorization and auditing for sensitive financial/administrative actions: payment settings, refund approval, role/permission changes, data exports, impersonation (if ever added), user management.

## Web/application security [Approved]

CSRF protection where applicable; XSS prevention (output encoding, sanitized rich text, CSP); SQL-injection prevention (Prisma parameterization, no unsafe raw queries); strict input validation (Zod); controlled CORS per brand domain; secure headers; SSRF-safe fetchers.

## Payments and secrets [Approved]

Payment credentials encrypted (envelope encryption, keys outside DB); never exposed to frontend; no raw card data stored; webhook signature verification; idempotent callbacks ([PAYMENTS](PAYMENTS.md)). Secrets via environment/secret manager; rotation procedure documented in [DEPLOYMENT](DEPLOYMENT.md).

## Files [Approved]

Secure uploads: type allow-list by content sniffing, size limits, randomized storage keys, private buckets for customer reference images and proofs, image re-encoding, optional malware scanning **[Open]**; signed URLs for access.

## Data protection

Sensitive data minimization; PII access logging for support roles; data export controls and audit (Phase 9: CSV exports need `finance.export` or `orders.export` with a fresh two-factor code, include customer details only when asked for and allowed by `customers.view`, are built with the requester's permissions at that moment, downloadable only by the requester for 24 hours, and audited when asked for and downloaded; spreadsheet formulas in exported text are neutralised); retention and deletion policies ([DATABASE](DATABASE.md)); consent records. Privacy/legal basis per market (UAE PDPL and others) **[Open — legal review]**.

## Audit [Approved]

Append-only audit log: actor, scope, action, target, before/after (redacted), IP, timestamp. Permission-change tracking. Activity logs visible per permission.

Tamper evidence (D10-08, Phase 10): the application can only add entries (no change or delete rights, a trigger that refuses changes, forced row security). For someone with full database access, each finished UTC day is sealed once an hour after midnight plus half an hour: the day's entries are written to `audit-YYYY-MM-DD.jsonl` and a SHA-256 fingerprint, chained to the previous day's, to `audit-YYYY-MM-DD.seal.json` in `AUDIT_SEAL_DIR`, and the seal is also recorded in the log. `pnpm --filter @matilda/api audit:verify [folder]` reports any day whose entries were changed, removed or added afterwards, an edited copy or seal, a missing day, entries dated before the first seal, and sealing that has stopped. The protection holds only if the folder is copied off the server with the backups (step 10.6) and checked against that copy; the copies hold audit data (IP addresses, redacted before and after values), so they are kept as securely as the backups.

## Operations [Approved]

Automated backups; dependency vulnerability monitoring (e.g., GitHub Dependabot/audit in CI); secure production configuration; private database access; Cloudflare WAF; Sentry and structured logging with redaction.

## Phase 2 verification (2026-11-25)

`pnpm audit --prod` clean (Phase 6: a critical `cross-spawn` advisory, reached only through dev tools, is fixed by a workspace override to 7.1.2; six moderate dev-tooling advisories remain); repository scan finds no committed secrets or default credentials; API and admin security headers checked; login is throttled (429 under load) and unauthenticated admin routes answer 401; Argon2id costs about 50 ms per hash. Open: admin Content-Security-Policy, per-instance throttling until Redis, moderate dev-tooling advisories in the Nest CLI. Details: [PROGRESS.md](PROGRESS.md).

## Phase 7 verification (2026-12-04)

`pnpm audit --prod` reports nothing; 8 moderate advisories remain in build and test tools (`glob`/`minimatch` through the Nest CLI and Jest among them). Reviewed: rich text is stored as structure and sanitized when rendered, so the editor is not trusted; external redirect targets can only be set by staff; purchase events go to fixed provider addresses with checked IDs; provider keys are encrypted and never returned. Fixed: line breaks in campaign names and subjects. To confirm when real providers are connected: the email adapter's header handling and the Google and Meta senders. Tests: `modules/marketing/phase7-hardening.int-spec.ts`.

## Phase 10 checks (2026-12-26)

Dependency audit: no high or critical advisory (mysql2 under the Prisma CLI fixed with an override); 1 low and 8 moderate remain in build and test tools. The admin now sends a Content-Security-Policy (no framing, plug-ins, `<base>` rewriting or forms to other sites), Cross-Origin-Opener-Policy and, in production, Strict-Transport-Security, like the storefront; checked on a production build, and the sandboxed email preview frame still shows. GitHub runs a secret scan (gitleaks) on every pull request. Each server refuses to start without its secrets or with placeholder values. Still to do on staging: the permission and brand-scope matrix, rate limits, upload abuse, sign-in and two-step checks against the live setup, and the outside penetration test (D10-07).

## Threat priorities

Cross-brand leakage; broken access control (IDOR); payment tampering and callback forgery; coupon/gift-card abuse; account takeover; upload abuse; OTP/SMS cost abuse; admin privilege escalation. Each has dedicated tests in [TESTING](TESTING.md).
