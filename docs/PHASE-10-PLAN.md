# Phase 10 Plan: Testing and Matilda Flower Launch

**Status: APPROVED by the owner on 2026-12-26, with D10-01 to D10-11 as recommended**, together with Phase 9. Written 2026-12-18. Hosting (D10-01): the owner already uses Google Cloud, so the host is Google Cloud in region me-central1 (Doha); the owner asked not to rewrite this plan for that yet.

Labels: **[Approved]** is from the owner's master prompt; **[Proposed]** needs review; **[Open]** is unresolved.

## 1. Scope [Approved]

From the roadmap: functional, security, performance, SEO and accessibility testing; staging; payment testing; backup verification; production deployment ([ROADMAP](ROADMAP.md), [TESTING](TESTING.md), [DEPLOYMENT](DEPLOYMENT.md), [SECURITY](SECURITY.md), [SEO](SEO.md)).

The goal is one thing: **matildaflower.com runs on the new platform, taking real orders, with the old site's addresses redirected and nothing lost.**

Rules that apply to every step: no test data in production; separate secrets and payment settings per environment; no secrets in Git; every release can be rolled back; the old site is not changed until the cutover step.

### Out of scope (later)

- Matilda Cake and Cookies by Matilda: Phase 11.
- Expenses, accounting software, CCAvenue settlement import (D9-09).
- Mobile apps, loyalty, gift cards, more markets: Phase 12.

## 2. Where we stand

**Built and working in development:** catalog, inventory, delivery, cart, checkout with cash on delivery, orders and production, CMS and SEO, the Matilda Flower storefront, finance and reports.

**Not yet proven:**

| Item | Why it matters |
|---|---|
| The storefront has no browser tests (the admin's 56 and all database tests passed on 2026-12-21) | The buying journey is only checked by hand |
| No CI, no production containers, no hosting, no staging | Nothing can be deployed yet |
| Card payment (8.8) and real email (8.11) moved to later | Customers cannot pay by card online or get confirmation emails |
| Real phones, a screen reader and a native Arabic speaker have not checked the storefront (8.13) | Automated checks miss real problems |
| Store data is incomplete (prices, delivery areas, fees, time slots, cut-off times, branch addresses, phones, hours, VAT, policy texts) | The shop cannot sell correctly without it |
| No redirect map from the old site | Lost search rankings and broken links |

## 3. Environments [Proposed]

| Environment | Purpose | Data |
|---|---|---|
| Development | Your computer | Development data, as today |
| Staging (`staging.matildaflower.com`) | Final testing, your review, staff training | Real catalog and settings; test orders and test customers only; never a copy of real customer data (D10-02) |
| Production (`matildaflower.com`, `admin.` and `api.` addresses) | The live shop | Real data only |

Each has its own database, Redis, media storage, secrets and payment settings (CCAvenue test settings on staging). Staging is password-protected and hidden from search engines.

## 4. Release pipeline [Proposed]

- **Every pull request:** format, lint, type checks, unit tests, database tests against a real PostgreSQL, build, dependency audit and a secret scan (GitHub Actions).
- **Merge to main:** containers built once, deployed to staging automatically, smoke tests run.
- **Production:** the same containers, deployed only after a person approves; database backup first; migrations as their own step; health check; automatic rollback to the previous version if the health check fails.
- **Migrations:** only backward-compatible changes in one release, so the previous version can still run if we roll back.

## 5. Steps and gates

| Step | Work | Gate |
|---|---|---|
| 10.1 | **Get the tests running again** (done 2026-12-26: admin and database 2026-12-21 and 2026-12-24, storefront browser tests added and passing 2026-12-26): fix Docker and disk space (with your permission), apply every migration including `finance_reporting`, run all database tests, admin and storefront browser tests, `pnpm build` and the Phase 9 speed check; fix what fails; rebuild the sales summary for past days | Everything green; results recorded in PROGRESS |
| 10.2 | **Continuous checks (CI)** (built 2026-12-26; proven on its first run on GitHub): GitHub Actions running section 4's pull-request checks, with PostgreSQL and Redis inside the run | A pull request shows all checks passing |
| 10.3 | **Production containers** (done 2026-12-26): one image each for the storefront, admin and API (the API image also runs the background worker with a different command); settings checked at start-up so a missing secret stops the app instead of running half-configured; health checks; no development defaults | Containers start locally against a clean database |
| 10.4 | **Hosting, domains and staging:** set up the host you choose (D10-01), Cloudflare DNS, certificates and firewall rules, media storage, managed database and Redis; staging online behind a password | **You choose the host and give access to Cloudflare and the domain registrar.** Staging reachable |
| 10.5 | **Monitoring** (started 2026-12-28: error tracking built, switched on with the Sentry account): error tracking (Sentry, already in the approved stack) with personal data removed, structured logs kept 30 days, uptime checks on every site, alerts by email or WhatsApp for downtime, errors, failed jobs, a full disk and failed backups | A test fault raises an alert |
| 10.6 | **Backups and a real restore** (started 2026-12-28: backup image and restore check built and tried locally; the real drill runs on the host): daily full backups plus point-in-time recovery, encrypted copies kept off the host, media versioning; a restore into a clean environment, timed, with the result written down (D10-04) | A restore succeeds within the agreed time |
| 10.7 | **Production data:** load the real catalog from the development import without the duplicate copies (Bloom Rose Bouquet needs your choice), the approved colours, store settings, delivery areas, fees, time slots, cut-off times, branches, VAT, policy pages and home page content; your staff accounts and roles; the checked Arabic text | **You supply the missing store data and the staff list.** A checklist shows every setting filled |
| 10.8 | **Card payment and email (steps 8.8 and 8.11):** CCAvenue in test mode on staging (successful, failed, cancelled and duplicate payments, refunds), then live settings; the email provider with the domain records that stop emails landing in spam (SPF, DKIM, DMARC); order, payment and password emails sent for real | **You supply CCAvenue test and live credentials and pick an email provider** (D10-06, D10-10) |
| 10.9 | **Acceptance testing on staging:** the full journey from choosing a product to delivery or cancellation, in English and Arabic, on phone and desktop; your staff try their own jobs (coordinator, production, rider, branch manager, finance); your test order; a written checklist with each item signed off | **You and your staff sign off** |
| 10.10 | **Security testing** (started 2026-12-26: audit seals, admin headers, dependency audit and secret scan done; staging checks and the outside test to come): dependency audit, code scan, security headers, rate limits, file upload abuse, the permission and brand-scope matrix rerun on staging, secrets check, admin sign-in and two-step sign-in checks; an outside penetration test (D10-07); tamper evidence for the audit log (D10-08); fixes for anything found | No high or critical finding left open |
| 10.11 | **Speed, accessibility, SEO and devices:** speed budgets on staging (home, category and product pages load their main content in under 2.5 seconds on a mid-range phone), a load test at three times your busiest day, automated accessibility checks, real iPhone and Android phones, a screen reader, a native Arabic speaker's check, an SEO crawl of staging (titles, descriptions, canonical tags, hreflang, structured data, sitemaps, product feed, picture addresses on the brand domain) | Budgets met; findings fixed or listed |
| 10.12 | **Old site move plan** (started 2026-12-26: crawl and proposed redirect map in docs/migration, waiting for approval): crawl matildaflower.com and export every address, title and description; a one-to-one redirect map into the redirect manager; old reviews and customers per D10-05; a written cutover and rollback plan; DNS time-to-live lowered a few days before | **You approve the redirect map and the cutover plan** |
| 10.13 | **Launch:** production release, smoke test with a real order, DNS switch at the agreed time (D10-09), redirects checked, Search Console told about the new sitemap; close watch for the first 72 hours | **You give the go-ahead on the day** |
| 10.14 | **After launch:** two weeks of daily checks (errors, orders, payments, failed deliveries, search console, missing pages log); fixes; docs updated (DEPLOYMENT, PROGRESS, CHANGELOG, runbook) | **You approve Phase 10 before Phase 11** |

Steps 10.1 to 10.3 need nothing from you and can start as soon as the plan is approved. As you asked, I build the steps one after another and stop only at the gates.

## 6. Decisions needing your approval

| ID | Decision | Recommendation | Impact if different |
|---|---|---|---|
| D10-01 | Hosting provider and region | A cloud with a UAE region (AWS Middle East UAE or Azure UAE North): one virtual machine running the containers, managed PostgreSQL with point-in-time recovery, managed Redis; media on Cloudflare R2 as already planned. Keeps customer data in the UAE and backups managed | A cheaper server outside the UAE saves money but puts customer data abroad and leaves backups to us |
| D10-02 | Staging data | Real catalog and settings; only test orders and test customers; never a copy of real customers | Real personal data on a less protected system |
| D10-03 | Releases | Staging automatic on merge; production only after a person approves; backup before every migration; automatic rollback on a failed health check | Releases that cannot be undone |
| D10-04 | Backup targets | At most 15 minutes of data lost (point-in-time recovery); shop back within 4 hours; daily backups kept 30 days, monthly kept 12 months; a restore drill before launch and every three months | Longer outages or more lost orders |
| D10-05 | Old site data (D8-05) | Products are already moved. Bring reviews across with their names and dates. Customers: bring their details only if they agreed to it, as accounts with no password that they claim through "forgot password". Old orders: not moved; kept as a read-only export file for staff | Moving old orders adds weeks and messy data; moving no customers loses repeat buyers' details |
| D10-06 | Payment at launch | Launch only when card payment works on the live site, alongside cash on delivery. Launching with cash on delivery only is possible if you decide to | Customers who expect to pay by card leave |
| D10-07 | Penetration test | An outside tester checks staging for one to two weeks before launch (paid) | Only our own checks before real money and customer data are involved |
| D10-08 | Audit log tamper evidence (revisits D2-18) | Each night, a copy of the day's audit entries with a fingerprint chained to the previous night's, stored with the backups, so a change to past entries can be detected | Someone with database access could change history unnoticed |
| D10-09 | Launch timing | A quiet weekday morning, never within two weeks of Valentine's Day, Mother's Day, Eid or other peak days; the old site stops taking orders at the switch, and its admin stays open 30 days for orders still in progress | A failed launch during your busiest week |
| D10-10 | Email provider | The email service of the chosen host (for example Amazon SES on AWS), or Postmark | Emails in spam or not delivered |
| D10-11 | Old site after launch | Keep the old site's files and database backed up for 12 months, not online | Nothing to fall back on if something was missed |

## 7. Information I need from you

1. **Hosting:** your budget and whether customer data must stay in the UAE (D10-01).
2. **Access:** Cloudflare, the domain registrar for matildaflower.com, Google Search Console and the current site's hosting or WordPress admin (for the crawl and exports).
3. **CCAvenue:** test and live credentials, and confirmation that matildaflower.com is the registered domain.
4. **Store data:** prices, delivery areas, fees, time slots, cut-off times, branch addresses, phones, opening hours, VAT rate and TRN, UAE invoice rules, privacy, terms and refund policy texts, contact and WhatsApp numbers, social media addresses.
5. **Product choices:** which Bloom Rose Bouquet to keep; the one product without a price.
6. **People:** staff names, emails and roles; who tests in step 10.9; a native Arabic speaker to check the text.
7. **Dates:** your preferred launch window and the peak days to avoid.
8. **Penetration test:** whether you will pay for an outside tester (D10-07).

## 8. Risks

| Risk | Mitigation |
|---|---|
| Tests run out of time on a busy PC, which hides real failures | Step 10.1 comes first and nothing is deployed until it is green |
| Card payment credentials arrive late | Asked for now; D10-06 lets you choose to launch with cash on delivery |
| Lost search rankings | One-to-one redirect map, Search Console, missing pages log watched daily after launch |
| Store data arrives late or incomplete | Checklist in 10.7; launch waits for it |
| Personal data leaks through logs, error reports or staging | Personal data removed from error reports; no real customers on staging; logs kept 30 days |
| A failed release on launch day | Tested rollback, backup before migrations, old site kept ready until the switch |
| A busy day overloads the server | Load test at three times the busiest day; the host can be enlarged without code changes |
| The development computer's Docker and disk problems | Fixed in 10.1; CI runs the database tests on GitHub as well, so one computer is no longer the only place tests run |
