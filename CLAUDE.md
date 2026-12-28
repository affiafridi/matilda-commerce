# CLAUDE.md — Matilda Commerce

Permanent entry point for all work on this repository. Read this first, then the relevant file in `docs/` before touching any feature.

## Current status

**Phase 1, Phase 2 (Multi-Store and Access Foundation) and Phase 3 (Product and Catalog Engine, approved 2026-11-26) are complete. Phase 4 (Inventory and Delivery Foundation) is complete and was approved by the owner on 2026-11-27 ([docs/PHASE-4-PLAN.md](docs/PHASE-4-PLAN.md)). Phase 5 (E-commerce and Checkout) is in progress per the approved [docs/PHASE-5-PLAN.md](docs/PHASE-5-PLAN.md) (steps 5.1 to 5.13, decisions D5-01 to D5-18): step 5.1 (foundations) is done; step 5.2 (schema, [docs/PHASE-5-SCHEMA-DRAFT.md](docs/PHASE-5-SCHEMA-DRAFT.md), approved, migration `commerce`) is done and steps 5.3 (pricing engine), 5.4 (cart API) 5.5 (promotions and coupons) and 5.6 (delivery fee, tax and signed quote), 5.7 (checkout) and 5.8 (order creation) and 5.9 (payment framework) and 5.11 (payment verification, expiry and abandoned carts) are done; step 5.10 (CCAvenue) needs the owner's test credentials and step 5.12 (admin screens and Playwright E2E) and step 5.13 (hardening) are done and were approved by the owner on 2026-11-30; step 5.10 (CCAvenue) is deferred until the owner supplies test credentials. **Phase 6 (Order and Production Management) is complete and was approved by the owner on 2026-12-04, per [docs/PHASE-6-PLAN.md](docs/PHASE-6-PLAN.md) (steps 6.1 to 6.13, decisions D6-01 to D6-16). Documents use standard defaults until the owner gives the UAE invoice rules; repricing covers only orders still waiting for payment. Known gaps are listed in [docs/PROGRESS.md](docs/PROGRESS.md). Phase 7 (CMS, SEO and Marketing) is in progress per the approved [docs/PHASE-7-PLAN.md](docs/PHASE-7-PLAN.md) (steps 7.1 to 7.13, decisions D7-01 to D7-14): step 7.1 is done; step 7.2 (schema, [docs/PHASE-7-SCHEMA-DRAFT.md](docs/PHASE-7-SCHEMA-DRAFT.md), approved, migration `content_seo_marketing`) is done, and steps 7.3 (pages and blog API), 7.4 (homepage, banners and menus API), 7.5 (public content API), 7.6 (SEO metadata and content checks), 7.7 (redirects and missing-address log), 7.8 (sitemaps, robots, product feed), 7.9 (tracking and consent), 7.10 (campaigns), 7.11 and 7.12 (admin screens with browser tests) and 7.13 (hardening) are done, and Phase 7 was approved by the owner on 2026-12-07. Phase 8 (Matilda Flower Storefront) is in progress per the approved [docs/PHASE-8-PLAN.md](docs/PHASE-8-PLAN.md) (branch `phase-8-storefront`): steps 8.1 to 8.7, 8.9, 8.10 and 8.12 are built and await the owner's review (look, test order, reviews); 8.8 (CCAvenue) needs test credentials, 8.11 (email) needs a provider account, and 8.13 (final Arabic, phone, accessibility, speed and security pass) is mostly done; real phones, a screen reader, a native Arabic check and the owner's approval are outstanding. The design direction is `docs/design/storefront-mockups/refined.html`; open items are at the top of [docs/PROGRESS.md](docs/PROGRESS.md). On 2026-12-18 the owner moved 8.8 and 8.11 to later and asked to move on to Phase 9; the Phase 9 plan ([docs/PHASE-9-PLAN.md](docs/PHASE-9-PLAN.md), steps 9.1 to 9.12, decisions D9-01 to D9-12) was approved by the owner on 2026-12-18 with D9-01 to D9-12 as recommended; step 9.1 (foundations) is done; the step 9.2 schema ([docs/PHASE-9-SCHEMA-DRAFT.md](docs/PHASE-9-SCHEMA-DRAFT.md)) was approved on 2026-12-18 and its migration `finance_reporting` was applied to the development database on 2026-12-21; steps 9.3 (money record), 9.4 (cash on delivery), 9.5 (day close), 9.6 (money reports API), 9.7 (operations reports API), 9.8 (sales analytics and daily summary), 9.9 (exports), 9.10 (Finance screens), 9.11 (Reports screens and Home period picker) and 9.12 (hardening) are built, and all database, browser and speed tests passed on 2026-12-21; a second review on 2026-12-24 fixed access, cash and export problems, and the owner approved Phase 9 on 2026-12-26, keeping the four open report rules as built. Phase 10 (Testing and Matilda Flower Launch) is in progress per the approved [docs/PHASE-10-PLAN.md](docs/PHASE-10-PLAN.md) (steps 10.1 to 10.14, decisions D10-01 to D10-11 as recommended, approved 2026-12-26; the host is Google Cloud, region me-central1 Doha, which the owner already uses).** Phase 3 history: Phase 3 (Product and Catalog Engine) is in progress per the approved [docs/PHASE-3-PLAN.md](docs/PHASE-3-PLAN.md): steps 3.1 (foundations) and 3.2 (catalog schema, [docs/PHASE-3-SCHEMA-DRAFT.md](docs/PHASE-3-SCHEMA-DRAFT.md), approved) are done, 3.3 (taxonomy and attributes API) is approved, 3.4 (products API) is approved, 3.5 (variations API) is approved, 3.6 (market pricing and price preview API) is approved, 3.7 (customization options API) is approved, and step 3.8 (add-ons and bundles API) is approved, and step 3.9 (media) is approved, and step 3.10 (public catalog read API) is approved, and step 3.11 (admin catalog screens and Playwright E2E) is approved, and step 3.12 (hardening) is done and awaits the owner's review before Phase 4.** Phase 2 summary per [docs/PHASE-2-PLAN.md](docs/PHASE-2-PLAN.md): steps 2.1 to 2.11 are done (customer authentication in 2.8; tenancy schema per [docs/PHASE-2-SCHEMA-DRAFT.md](docs/PHASE-2-SCHEMA-DRAFT.md); staff authentication in 2.6, which the owner approved; admin management APIs in 2.7); admin design approved (D2-21), the admin shell and sign-in screens built in 2.9 (approved), and the switchers, management screens and Playwright E2E built in 2.10 (approved), and hardening and verification in 2.11, all approved. Do not skip review gates in later phases (Phase 3 step 3.2 stops for the schema review), and do not start Phase 3 or move between phases without explicit owner approval. See [docs/PROGRESS.md](docs/PROGRESS.md), [docs/ROADMAP.md](docs/ROADMAP.md) and the run commands in [README.md](README.md) (`pnpm install`, `pnpm dev`, `pnpm check`; ports: storefront 3000, admin 3001, API 4000, Docker PostgreSQL 5434 (5432/5433 are used by native installs), Redis 6379; start/stop the database with `pnpm docker:up` / `pnpm docker:down`).

**Admin interface rebuild ([docs/ADMIN-REBUILD-PLAN.md](docs/ADMIN-REBUILD-PLAN.md), approved 2026-12-07): steps A.1 to A.9 are built and await the owner's final review.**

## What this is

A fully custom, multi-brand, multi-market, multi-branch commerce platform ("Matilda Commerce").
Brands: **Matilda Flower** (http://matildaflower.com, first launch), **Matilda Cake** (https://matildacake.com), **Cookies by Matilda** (https://cookiesbymatilda.com).
The engine must never be flower-specific: Matilda Cake's complexity (variations, customization, add-ons, delivery restrictions, promotions) shapes the core. First active market: UAE only. See [docs/PROJECT-OVERVIEW.md](docs/PROJECT-OVERVIEW.md).

## Approved architecture (summary)

- Modular monolith in a pnpm monorepo, one GitHub repo. No microservices.
- `apps/storefront` (Next.js App Router, one codebase, per-brand themes), `apps/admin` (Next.js), `apps/api` (NestJS, REST). Shared `packages/*`.
- Only the API talks to PostgreSQL (Prisma). Storefront/admin use secured APIs.
- Hierarchy: **Brand → Market/Country → Branch**. Brand is resolved server-side from trusted domain config; never trust a client-sent store ID.
- Authoritative pricing, inventory, payment and order logic lives in the backend only.
- Not allowed: WooCommerce, Shopify, Medusa, or any e-commerce framework as the new backend.
- Stack and introduction timing: [docs/TECH-STACK.md](docs/TECH-STACK.md). Add dependencies only when a feature needs them; no unapproved technologies.

Details: [ARCHITECTURE](docs/ARCHITECTURE.md) · [FOLDER-STRUCTURE](docs/FOLDER-STRUCTURE.md) · [DATABASE](docs/DATABASE.md) · [API](docs/API.md) · [MULTI-STORE](docs/MULTI-STORE.md)

## Non-negotiable engineering rules

1. Strict TypeScript. Clean, modular, reusable code; no needless abstractions or duplication.
2. Every protected API independently verifies permission **and** data scope (brand/market/branch). Frontend hiding is not security. Never hardcode authorization on role names; use permissions.
3. Staff and customer auth are logically separate.
4. Money: no floating point (integer minor units or Decimal). Prices, discounts, stock and delivery rules are recalculated by the backend; never trust client prices or payment-success claims.
5. Inventory changes are transactional and concurrency-safe. Orders keep historical snapshots.
6. Controlled state machines for order/payment/fulfillment status.
7. Business rules (delivery, cutoffs, restrictions, branches, prices) are configurable in admin, never hardcoded to a brand/branch/category.
8. Payment secrets encrypted, never in frontend/logs/Git. Never store raw card data. Refunds use the original transaction's merchant config.
9. Cache keys always include brand, market, language; never cache private customer data across sessions.
10. No fake/mock business data as production functionality. No secrets committed.
11. Consider the impact on every brand, market and branch before changing anything. Do not modify unrelated functionality or remove features without authorization.
12. Do not change architectural decisions without discussing with the owner; record decisions in [DECISIONS](docs/DECISIONS.md).

## UI/UX standards

Premium, editorial, restrained; never generic AI/SaaS styling (no excess gradients, glassmorphism, glow, pills, card-in-card, emoji icons, default component-library look). Admin = enterprise commerce tool (Shopify-Admin-like usability; tables/forms/drawers over oversized cards). WCAG 2.2 AA, mobile-first, full RTL, reduced motion. Do not invent brand colors/logos — ask the owner for assets. Full rules: [docs/DESIGN-SYSTEM.md](docs/DESIGN-SYSTEM.md).

## Workflow (once development is authorized)

- Read this file and the relevant docs before implementing.
- Understand existing code before modifying it.
- Add/maintain automated tests ([TESTING](docs/TESTING.md)).
- Update docs when behavior changes; update `PROGRESS.md` after each task, `DECISIONS.md` for architectural decisions, `CHANGELOG.md`, and keep `ROADMAP.md` current.
- Report incomplete work and known issues accurately. A UI existing is not "done".

## Git and GitHub workflow (this project only)

Owner's standing instruction (2026-12-28). It applies in every session in this repository, without being asked for again, and to no other project. The rules above stay in force: review gates, phase approvals and docs updates come first.

### When it applies

- **Development work** ("fix this", "implement", "update the design", "optimize", "complete this task"): do the whole flow below without separate requests for the branch, commits, push or pull request.
- **Questions, ideas, reviews, investigations:** no branches, commits, issues or pull requests.
- **"Local only":** no push and no pull request.
- If GitHub access is missing, finish the safe local work and say what remains.

### Before starting

1. Check the branch, working tree, remote, open pull requests and related issues; fetch.
2. Keep all uncommitted or unpushed work. Never overwrite, discard or commit work that is not part of the task. The owner also works on another computer, so a remote branch can hold newer commits.
3. Continue the task's own branch if it has one and its pull request is still open. Otherwise branch from the latest `origin/main`. Never reuse a branch whose pull request is merged; check it first for commits that never reached `main` and report them.

### Branches

- `main` is the default branch and changes only through pull requests. There is no separate development branch.
- Name: `type/short-name` with `feature`, `fix`, `refactor`, `performance`, `security`, `docs` or `chore`, for example `feature/ccavenue-payment`, `fix/checkout-validation`. Work on an approved phase step may use `phase-10-short-name`.
- One branch and one pull request per task. Small follow-up edits go to the same ones.

### Commits

- Conventional Commits in the style already used here: `feat: cash on delivery from rider to branch (phase 9 step 9.4)`. A scope is optional: `fix(checkout): ...`.
- Commit when a part is complete and checked. Read the full diff first and stage files by name, never everything blindly.
- Never commit secrets, `.env` files, keys, database dumps or `data/`. This repository's visibility can be public: treat every push as published.
- Keep the configured Git identity. Never invent authors or co-authors, change timestamps, or make empty or artificially split commits.

### Checks before a push

| Change | Run |
|---|---|
| Any code | `pnpm check` (format, lint, types, unit tests, builds) |
| Database, API or permissions | also `pnpm test:int` (needs `pnpm docker:up`) |
| `schema.prisma` or migrations | also `pnpm --filter @matilda/api exec prisma validate`, and read the migration SQL |
| Dependencies | also `pnpm audit --audit-level high` |
| Storefront or admin screens | also that app's `test:e2e`, when a browser is available |
| `.claude/hooks` | `node --test .claude/hooks/guard-git.test.mjs` |

Documentation-only changes need only a diff review. Fix what the change broke, and report older failures separately. Never say a check passed if it was not run, and never disable a test or CI check to get a pass. No destructive database command and no production migration without the owner's explicit approval.

### Pull requests

- The owner has authorized pushing feature branches and opening pull requests to `main` in this repository for requested work. Before pushing, check whether the push or pull request would start a deployment; if it would, ask first. On 2026-12-28 the only GitHub workflow was `Checks`, which deploys nothing. Google Cloud triggers are not visible from the repository.
- Update the open pull request if there is one, otherwise create one. Use the repository's template if one is added.
- Contents, only where they apply: summary, purpose, changes, testing done, database changes, security, deployment needs, related issues, breaking changes. Keep it short.
- Then follow the `Checks` run and report failures.

### Merging and production

- Never merge without the owner's explicit approval of that pull request. When approved: confirm checks and reviews, use a merge commit (as pull requests 1 and 2 did), confirm it worked, update local `main` with a fast-forward, and delete the finished branch only if everything in it is in `main`.
- Never deploy to production without explicit approval.
- Never force push, bypass branch protection, delete unrelated branches or files, reset or discard existing work, or change repository visibility or GitHub security settings.
- `.claude/hooks/guard-git.mjs` blocks pushes to `main`, `master` and `production`, force pushes and visibility changes, and asks before a merge. Do not work around it. It covers only commands Claude runs, so it does not replace branch protection on GitHub.

### Contribution quality and achievements

- Real work comes first. Never create issues, pull requests, commits, stars or activity to earn a GitHub achievement, and never lower quality or skip a review for one.
- Mention an opportunity only when it is real: a low-risk change that may be merged without review (YOLO), an issue solved within minutes (Quickdraw), true pair work with another person (Pair Extraordinaire; AI help does not count), a GitHub Discussion the owner could answer (Galaxy Brain; draft on request, never post), a reusable tool worth open-sourcing (Starstruck; never company or client code without approval), a dependency worth sponsoring (Public Sponsor; never pay).
- Tier numbers are community estimates. Give progress only when it changes, and separate counted figures from guesses.
- Suggest documentation, changelog and setup improvements when the work shows they are needed.

### Report after a finished task

Short, leaving out lines that do not apply: Project, Task, Branch, Commits, Files changed, Tests, Build, Security checks, Pull request URL, CI status, Merge status, Deployment status, Achievement opportunity, Next action required.

### Turning it off

- For one task: the owner says "local only", "no pull request" or "skip the Git workflow".
- For the guard on one computer: `"disableAllHooks": true` in `.claude/settings.local.json` (not committed). Only the owner does this.

## Documentation map

| Area | File |
|---|---|
| Index | [docs/README.md](docs/README.md) |
| Business | [PROJECT-OVERVIEW](docs/PROJECT-OVERVIEW.md), [REQUIREMENTS](docs/REQUIREMENTS.md), [FEATURE-PARITY](docs/FEATURE-PARITY.md) |
| Technical | [TECH-STACK](docs/TECH-STACK.md), [ARCHITECTURE](docs/ARCHITECTURE.md), [FOLDER-STRUCTURE](docs/FOLDER-STRUCTURE.md), [DATABASE](docs/DATABASE.md), [API](docs/API.md) |
| Domain | [MULTI-STORE](docs/MULTI-STORE.md), [ROLES-AND-PERMISSIONS](docs/ROLES-AND-PERMISSIONS.md), [CUSTOMER-AUTH](docs/CUSTOMER-AUTH.md), [PRODUCT-ENGINE](docs/PRODUCT-ENGINE.md), [INVENTORY](docs/INVENTORY.md), [CART-AND-CHECKOUT](docs/CART-AND-CHECKOUT.md), [PAYMENTS](docs/PAYMENTS.md), [DELIVERY](docs/DELIVERY.md), [ORDER-MANAGEMENT](docs/ORDER-MANAGEMENT.md) |
| Experience | [MULTILINGUAL](docs/MULTILINGUAL.md), [ADMIN-PANEL](docs/ADMIN-PANEL.md), [SEO](docs/SEO.md), [CMS-AND-MARKETING](docs/CMS-AND-MARKETING.md), [NOTIFICATIONS](docs/NOTIFICATIONS.md), [DESIGN-SYSTEM](docs/DESIGN-SYSTEM.md) |
| Quality/Ops | [SECURITY](docs/SECURITY.md), [PERFORMANCE](docs/PERFORMANCE.md), [TESTING](docs/TESTING.md), [DEPLOYMENT](docs/DEPLOYMENT.md) |
| Project mgmt | [ROADMAP](docs/ROADMAP.md), [PROGRESS](docs/PROGRESS.md), [DECISIONS](docs/DECISIONS.md), [CHANGELOG](docs/CHANGELOG.md) |

## Conventions for docs

Each requirement is labeled **[Approved]** (owner's master prompt), **[Proposed]** (suggested implementation, needs review), **[Open]** (unresolved question) or **[Assumption]**. Existing-site features are **Confirmed**, **Proposed** or **Requires verification**.
