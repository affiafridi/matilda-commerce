# Runbook

How to run Matilda Commerce in staging and production: the jobs someone does by hand, and what to do when something goes wrong. Commands for the API run inside the API image (`node dist/cli/...`) or, on a development computer, as `pnpm --filter @matilda/api <script>`. Hosting itself (Google Cloud, Cloudflare) is set up in Phase 10 step 10.4; the steps here hold for any host.

## Releases

1. A pull request passes the GitHub checks (`.github/workflows/checks.yml`).
2. Build the three images from one commit (`docker build --target api|storefront|admin .`). The web images take `API_INTERNAL_URL` and `NEXT_PUBLIC_SENTRY_DSN` as build arguments.
3. **Backup before a migration** (D10-03): run the backup job below, or take a managed snapshot.
4. Run the migrations as their own step with the new API image: `node node_modules/prisma/build/index.js migrate deploy` (owner role in `MIGRATION_DATABASE_URL`).
5. Start the new containers. Each one stops at start-up if a setting is missing, and has a health check: API `/api/v1/health/ready`, storefront and admin `/api/health`.
6. **Rolling back:** start the previous images again. Migrations are written to be backward compatible (expand, then contract), so the previous API runs on the newer database. Restore from a backup only if data is damaged.

## Backups and restore (D10-04)

- **Managed backups:** the managed PostgreSQL keeps daily backups and point-in-time recovery (at most 15 minutes of data lost). Restoring from it is done in the cloud console, into a new instance.
- **Off-host copy:** `infrastructure/backup` builds a small image (`docker build -t matilda-backup infrastructure/backup`) whose `backup.sh` writes an encrypted dump (`gpg`, AES-256) and the encrypted audit seals, with checksums, to `BACKUP_DIR`. It runs daily. Daily copies are kept 30 days, the copy of the 1st of each month for a year. The database role it uses must read every row (`BYPASSRLS` or superuser), because every table uses forced row security.
- **The passphrase** (`BACKUP_PASSPHRASE_FILE`) is kept in the secret store **and** somewhere outside the cloud account. Without it no backup can be read.
- **Restore drill** (before launch, then every three months): start a clean, separate PostgreSQL 17 server and run `restore-check.sh <backup folder> <stamp>` with `RESTORE_ADMIN_URL` pointing at it. It checks the checksums, decrypts, restores, lists the migrations and row counts, and prints the time taken. Write the result in PROGRESS. Tried on 2026-12-28 with the development database: restored and checked in 15 seconds.
- **After a restore:** run `node dist/cli/audit-seal.js verify <folder>` against the seals from the off-host copy, and `node dist/cli/media-avif.js` once for pictures.

## Audit log seals (D10-08)

The API seals each finished day once an hour after midnight UTC into `AUDIT_SEAL_DIR` (`/data/audit-seals`). Check it monthly, and after any incident, against the copy in the backups: `node dist/cli/audit-seal.js verify <folder>`. Every problem it lists is a reason to investigate. "Sealing seems to have stopped" means the job or Redis is down.

## Pictures on Cloudflare R2

1. Create a private bucket and an API token limited to it (object read and write).
2. Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET`, keeping `MEDIA_STORAGE=local`, and run `node dist/cli/media-copy-to-r2.js`. It skips files already copied, so it can be run again.
3. Set `MEDIA_STORAGE=r2`, restart the API, and run the copy once more for anything uploaded in between.
4. Turn on object versioning for the bucket (D10-04), so a deleted or overwritten picture can be recovered.

Pictures and CSV exports stay private: the API serves them, and the bucket is never public.

## Error tracking (Sentry)

Set `SENTRY_DSN` (and `SENTRY_ENVIRONMENT`, e.g. `staging`) for the API and the two web servers, and build the web images with `NEXT_PUBLIC_SENTRY_DSN` for browser errors. Reports never carry who the error happened to. The visitor's IP address, cookies, request headers and bodies, query strings and local variables are not collected, and emails, phone numbers and tokens in messages are masked (`packages/commerce/src/error-report.ts`). Reported: API server errors (500 and above), failed background jobs, storefront and admin server errors, and browser errors.

## Redirects from the old site

After the owner approves `docs/migration/matildaflower-redirect-map.csv` (rows still marked `review` are changed to `approved` or `skip`):

1. Preview: `node dist/cli/import-redirects.js <map.csv> --brand <brand slug>`
2. Load: the same with `--apply`. It never overwrites a different redirect staff already set up. It lists those as conflicts, and staff resolve them in the admin. The load is audited.
3. After the domain switch, watch the missing-pages log in the admin daily for two weeks.
