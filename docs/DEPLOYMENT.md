# Deployment and Infrastructure

**Phase 0: nothing is to be configured.** This document is a plan.

## Components [Approved]

GitHub (single repo) · Docker · Nginx reverse proxy · GitHub Actions CI/CD · Cloudflare (DNS, CDN, WAF) · PostgreSQL · Redis · Cloudflare R2.

## Environments [Approved]

Development, Staging, Production — each with its own database, Redis, R2 bucket/prefix, secrets, and **separate payment credentials** (staging uses test merchant settings).

## Topology [Proposed]

Initially shared infrastructure hosts everything: containers for `storefront`, `admin`, `api`, `worker` behind Nginx; PostgreSQL (private network only); Redis; R2 for media. Applications deploy **independently** (each its own image/pipeline) while sharing the backend. Separation later if traffic, availability or regulatory needs require it ([ARCHITECTURE](ARCHITECTURE.md)). Hosting provider/region (UAE data residency preference?) is **[Open]**.

## Requirements [Approved]

Secure HTTPS (TLS via Cloudflare + origin certs); private DB access; environment variables; secret management (no secrets in Git); automated deployment; **rollback procedures**; application health checks; error monitoring (Sentry); structured logging (Pino); **automated off-site database backups** and tested **restoration procedures**; resource monitoring; database migration procedures; controlled production releases.

## CI/CD [Proposed]

PR: lint, type-check, tests, build, dependency audit. Merge to main → staging deploy → smoke tests → manual approval → production deploy (blue/green or rolling) → health-check gate → auto-rollback on failure. Migrations: backward-compatible (expand/contract), run as a gated step, backup before destructive changes.

## Continuous checks (Phase 10 step 10.2)

`.github/workflows/checks.yml` runs on every pull request and every push to `main`, in three parallel jobs:

- **Code:** format, lint, type checks, all unit tests, production builds of every app, and a dependency audit that fails on any high or critical advisory (`pnpm audit --audit-level high`).
- **Secret scan:** gitleaks over the whole history.
- **Database tests:** every `*.int-spec.ts` against PostgreSQL 17 and Redis 7 started inside the run, with the same two roles as development (`infrastructure/postgres/bootstrap.sql`) and passwords and secrets that exist only in that run.

Browser tests are not part of the run yet: they use Microsoft Edge on Windows today and are run on the development computer before each release.

## Container images (Phase 10 step 10.3)

One `Dockerfile` at the root builds three images (`--target api`, `storefront`, `admin`) on Node 24. Each runs as the unprivileged `node` user, has a health check, and stops at start-up with a list of what is missing when a setting is absent or still a placeholder: the API in staging and production needs the database, Redis, the encryption key ring, the proxy secret, the password pepper, the quote signing key and the real admin address; the storefront needs the API address and the proxy secret; the admin needs the API address.

- **API image:** `node dist/main.js` serves the API and runs its background jobs; `node dist/cli/seed.js bootstrap` loads the reference data into a new database. **Migrations image** (`--target migrate`): only the Prisma CLI, the schema and the migrations; it runs `prisma migrate deploy` with `MIGRATION_DATABASE_URL` (owner role) as its own step before a release. Keeping the CLI out of the API image takes it from 1.1 GB to the size measured in [PROGRESS](PROGRESS.md). Uploaded pictures are stored in `/data/media` while `MEDIA_STORAGE=local`, a persistent volume; with `MEDIA_STORAGE=r2` they live in a private Cloudflare R2 bucket ([RUNBOOK](RUNBOOK.md#pictures-on-cloudflare-r2)). The nightly audit seals (D10-08) are written to `/data/audit-seals`, also a persistent volume, and must be copied off the server with the database backups; `node dist/cli/audit-seal.js verify <copy>` checks a copy.
- **Storefront and admin images:** Next.js standalone servers. Their forwarding rules to the API are fixed when the image is built, from the `API_INTERNAL_URL` build argument (default `http://api:4000`), so every environment must reach the API under that internal name; the same address is also given at run time.
- **Health addresses:** API `/api/v1/health` (running) and `/api/v1/health/ready` (database and Redis reachable); storefront and admin `/api/health` (running, without calling the API).

`node infrastructure/docker/check.mjs` builds the three images, starts them with a clean database and Redis (`infrastructure/docker/compose.check.yml`, passwords made up for that run), checks every health address, checks that each image refuses to start without its settings, and removes everything again.

## Domains

Per-brand domains map to the trusted domain→brand configuration ([MULTI-STORE](MULTI-STORE.md)); DNS and TLS for `matildaflower.com`, `matildacake.com`, `cookiesbymatilda.com` (and `www` variants) managed via Cloudflare. Cutover for existing live sites follows the SEO migration plan ([SEO](SEO.md)); existing sites are **not modified** in Phase 0.

## After the first deployment

Run `pnpm --filter @matilda/api media:avif` once, so pictures uploaded before AVIF existed get their AVIF copies (it skips the ones that have them, so it is safe after a restore too).

## Backups and DR

The off-host backup image and the restore check are in `infrastructure/backup`; how to run them, and the other jobs done by hand, are in the [RUNBOOK](RUNBOOK.md).

Daily full + frequent WAL/PITR if supported; off-site encrypted copies; retention policy **[Open]**; RPO/RTO targets **[Open]**; restore drills ([TESTING](TESTING.md)); R2 object versioning.

## Open

Hosting vendor; sizing; WAF rules; staging data policy (anonymized copies only); maintenance-window policy during peak seasons.
