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

## Git and GitHub workflow

Set by the owner on 2026-12-28 for this project only. Claude follows it in every session without being reminded. Where it differs from Claude Code's general habits, it wins. The phase plans, review gates and the rules above still apply: a pull request is how work is handed in, not an approval.

**When it applies.** Development work, such as a feature, fix, improvement, refactor or design change, an approved phase step, or "complete this task". Claude then handles the branch, commits, push and pull request without being asked separately.
- Not for questions, explanations, ideas, reviews or investigations: no branches, commits, issues or pull requests for those.
- "Local only", "don't push" or "no git" for a task means commit at most, with no push or pull request.
- "Don't commit" means leave the changes uncommitted.

**Repository facts** (check again when they may have changed):
- `origin` is `https://github.com/affiafridi/matilda-commerce`, a **public** repository: everything committed is world-readable.
- The default branch is `main`. It changes only through pull requests the owner merges on GitHub, as a merge commit; #1 and #2 were merged that way.
- No pull request template and no CONTRIBUTING file exist.
- What a push triggers: `.github/workflows/checks.yml` runs on every pull request and on pushes to `main`, and GitGuardian scans pull requests. **Nothing deploys yet.** When step 10.4 adds deployment, record here which branch deploys where, and ask before any push that would reach production.
- GitHub CLI (`gh`) is not installed (2026-12-28). Until it is, open pull requests with the Claude app's "Create PR" action, or give the owner the compare link `https://github.com/affiafridi/matilda-commerce/compare/main...<branch>`.

**Before starting.**
- Check `git status` and the current branch, `git fetch origin --prune`, and the open pull requests.
- Keep any uncommitted work and never stage changes that aren't part of the task. If unrelated changes are in the way, ask.

**Branches.**
- Never commit to, push to or force-push `main`, `master` or `production`.
- One branch per task. Continuing the same task reuses its branch and its pull request.
- New work starts from an up-to-date `origin/main` and is named by type: `feature/…`, `fix/…`, `refactor/…`, `perf/…`, `security/…`, `docs/…`, `test/…`, `chore/…`. Phase-sized work keeps the `phase-<n>-<name>` style.
- Ongoing Phase 10 work stays on `phase-8-storefront` (a historical name) until its open commits are merged; after that, new tasks branch from `main`.
- If a task needs work that isn't merged yet, branch from that branch and say so in the pull request.

**Commits.**
- Commit when a task, or an approved phase step, reaches a complete and checked point. One commit per such point: no empty commits, no commits split up to look busy.
- During back-to-back phase work, commit each finished step without asking, and push once at the end of the turn.
- Read the whole diff first. Stage files by name; use `git add -A` only when every change in the tree belongs to the task.
- Never commit `.env*` other than `.env.example`, keys, tokens, passwords, database dumps (`data/` is ignored for this), backup or drill files, or the owner's own import files. Scan the staged diff for secrets before every commit.
- Messages follow the repository's Conventional Commits style (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `perf:`, `chore:`, optional scope such as `fix(checkout):`), with plain-language subjects.
- Use the configured Git identity (Affi Afridi, linked to `affiafridi` on GitHub) and never change it.
- Keep the `Co-Authored-By: Claude …` line Claude Code adds: it is accurate, and GitHub shows it as the `claude` account. Add another co-author only for a real person who worked on the change, with the name and email the owner gives.
- Never amend or rewrite pushed commits, change commit dates, or create activity for its own sake.

**Checks before pushing.** Use the project's pnpm scripts.
- Every time: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, and the unit tests of the apps touched (`pnpm test`, or one package's tests).
- When relevant:
  - the production build (`pnpm build`) when Next.js pages or config change;
  - `node infrastructure/docker/check.mjs` (with `DOCKER_CONTEXT=default`) when the Dockerfile or compose files change;
  - `prisma validate` and a read-through of the migration when the schema changes;
  - `pnpm audit --audit-level high` when dependencies change.
- The database tests (`pnpm test:int`, 20+ minutes) and the Playwright suites run only when the change touches that area. Say why first, as the owner prefers; GitHub's checks run them on every pull request anyway.
- Fix problems the change caused, and report problems that were already there separately. Never claim a check passed if it didn't run. Never skip or disable a test or CI step to get green.
- Never run destructive database commands (`migrate reset`, drops, truncates) or migrations against anything other than the local development database without the owner's explicit approval.

**Push and pull request.**
- After the commits and checks, push the task branch (`git push -u origin <branch>`).
- If the branch already has an open pull request, the push updates it; update its description if the scope grew.
- Otherwise open one into `main`, one per task: never one for each small edit within the same task. Its body covers, briefly and only where relevant:
  - summary and purpose
  - changes
  - testing done
  - database changes
  - security
  - deployment needs
  - related issues
  - breaking changes
- Then read its checks, report failures, and fix the ones the change caused.
- The owner authorized these pushes and pull requests for this repository on 2026-12-28.

**Merging.** Only with the owner's explicit approval in chat for that pull request.
1. Check that required checks and reviews have passed.
2. Merge with a merge commit, and confirm the merge.
3. Update local `main` with `git switch main && git pull --ff-only`, keeping unrelated local work.
4. Delete the task branch only if the owner agrees.

Never bypass branch protection or change repository visibility, security or other GitHub settings.

**Guard hook.** `.claude/settings.json` runs `.claude/hooks/guard-git-push.mjs` before each of Claude's shell commands. It blocks pushes to `main`, `master` or `production`, including when one of them is the current branch, and blocks force, mirror, `--all` and delete pushes of those branches. It doesn't affect the owner's own terminal or GitHub. To pause it, set `"disableAllHooks": true` in `.claude/settings.local.json` (not committed), or remove the entry from `.claude/settings.json`.

**Completion report.** After a development task, end with a short report. Leave out lines that don't apply.
- Project
- Task
- Branch
- Commits
- Files changed
- Tests
- Build
- Security checks
- Pull request
- CI status
- Merge status
- Deployment status
- Achievement note (only when there is a real one)
- Next action

**GitHub achievements, honestly.** Earn them only through real work, never at the cost of quality, security or the owner's reputation. Thresholds are community estimates; GitHub publishes no full rules.
- *Pull Shark:* earned. On 2026-12-28 two pull requests had been merged. The next tiers are reported at 16, 128 and 1,024 merged pull requests; using pull requests for all work gets there naturally.
- *Quickdraw* (closing within 5 minutes) and *YOLO* (merging without a review): mention a genuine chance; never create issues or pull requests, or merge, just for a badge. Merging stays the owner's call.
- *Pair Extraordinaire:* only real co-authors count. Don't count the Claude line toward it.
- *Galaxy Brain, Starstruck, Public Sponsor:*
  - Suggest discussions to answer, reusable open-source ideas or projects worth sponsoring when genuinely relevant.
  - Never post answers or pay for anything without the owner's approval.
  - Never publish this project's code elsewhere without the owner's approval.
  - Never use stars bought, traded or faked.
- Mention progress only when something changed; don't explain the achievements after every task.

## Documentation map

| Area | File |
|---|---|
| Index | [docs/README.md](docs/README.md) |
| Business | [PROJECT-OVERVIEW](docs/PROJECT-OVERVIEW.md), [REQUIREMENTS](docs/REQUIREMENTS.md), [FEATURE-PARITY](docs/FEATURE-PARITY.md) |
| Technical | [TECH-STACK](docs/TECH-STACK.md), [ARCHITECTURE](docs/ARCHITECTURE.md), [FOLDER-STRUCTURE](docs/FOLDER-STRUCTURE.md), [DATABASE](docs/DATABASE.md), [API](docs/API.md) |
| Domain | [MULTI-STORE](docs/MULTI-STORE.md), [ROLES-AND-PERMISSIONS](docs/ROLES-AND-PERMISSIONS.md), [CUSTOMER-AUTH](docs/CUSTOMER-AUTH.md), [PRODUCT-ENGINE](docs/PRODUCT-ENGINE.md), [INVENTORY](docs/INVENTORY.md), [CART-AND-CHECKOUT](docs/CART-AND-CHECKOUT.md), [PAYMENTS](docs/PAYMENTS.md), [DELIVERY](docs/DELIVERY.md), [ORDER-MANAGEMENT](docs/ORDER-MANAGEMENT.md) |
| Experience | [MULTILINGUAL](docs/MULTILINGUAL.md), [ADMIN-PANEL](docs/ADMIN-PANEL.md), [SEO](docs/SEO.md), [CMS-AND-MARKETING](docs/CMS-AND-MARKETING.md), [NOTIFICATIONS](docs/NOTIFICATIONS.md), [DESIGN-SYSTEM](docs/DESIGN-SYSTEM.md) |
| Quality/Ops | [SECURITY](docs/SECURITY.md), [PERFORMANCE](docs/PERFORMANCE.md), [TESTING](docs/TESTING.md), [DEPLOYMENT](docs/DEPLOYMENT.md), [RUNBOOK](docs/RUNBOOK.md) |
| Project mgmt | [ROADMAP](docs/ROADMAP.md), [PROGRESS](docs/PROGRESS.md), [DECISIONS](docs/DECISIONS.md), [CHANGELOG](docs/CHANGELOG.md) |

## Conventions for docs

Each requirement is labeled **[Approved]** (owner's master prompt), **[Proposed]** (suggested implementation, needs review), **[Open]** (unresolved question) or **[Assumption]**. Existing-site features are **Confirmed**, **Proposed** or **Requires verification**.
