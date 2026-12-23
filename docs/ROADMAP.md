# Roadmap

All application development phases are **pending**. Do not proceed from one phase to another without owner approval.

| Phase | Name | Status |
|---|---|---|
| 0 | Planning and Documentation | **Complete** |
| 1 | Project Foundation | **Complete** (2026-11-25; awaiting owner approval to start Phase 2; DB connectivity unverified) |
| 2 | Multi-Store and Access Foundation | **Complete and approved by the owner** (2026-11-25); Phase 3 not started and needs explicit approval |
| 3 | Product and Catalog Engine | **Complete and approved by the owner** (2026-11-26; [PHASE-3-PLAN.md](PHASE-3-PLAN.md), steps 3.1 to 3.12) |
| 4 | Inventory and Delivery Foundation | **Complete and approved by the owner** (2026-11-27; [PHASE-4-PLAN.md](PHASE-4-PLAN.md), steps 4.1 to 4.13) |
| 5 | E-commerce and Checkout | **Complete and approved by the owner** (2026-11-30; [PHASE-5-PLAN.md](PHASE-5-PLAN.md), steps 5.1 to 5.9 and 5.11 to 5.13; step 5.10 CCAvenue is deferred until the owner supplies test credentials) |
| 6 | Order and Production Management | **Complete**, approved by the owner 2026-12-04 ([PHASE-6-PLAN.md](PHASE-6-PLAN.md), steps 6.1 to 6.13) |
| 7 | CMS, SEO and Marketing | **Complete, approved by the owner on 2026-12-07** (plan approved 2026-12-04, [PHASE-7-PLAN.md](PHASE-7-PLAN.md), steps 7.1 to 7.13 done) |
| 8 | Matilda Flower Storefront | **In progress** (plan approved 2026-12-08, [PHASE-8-PLAN.md](PHASE-8-PLAN.md)); steps 8.1 to 8.7, 8.9, 8.10 and 8.12 built and awaiting review; 8.8 (card payment) and 8.11 (email sending) moved to later by the owner on 2026-12-18; 8.13 needs devices, a native Arabic check and the owner's approval (see [PROGRESS.md](PROGRESS.md)) |
| 9 | Finance and Operational Reporting | **In progress** (plan approved 2026-12-18, [PHASE-9-PLAN.md](PHASE-9-PLAN.md)); steps 9.1 to 9.12 built and tested (all database and browser tests passed 2026-12-21); owner's screen review and Phase 9 approval outstanding |
| 10 | Testing and Matilda Flower Launch | Pending; plan drafted 2026-12-18 ([PHASE-10-PLAN.md](PHASE-10-PLAN.md), steps 10.1 to 10.14, D10-01 to D10-11), awaiting the owner's review |
| 11 | Matilda Cake and Cookies Expansion | Pending |
| 12 | Future Expansion | Pending |

## Phase scopes [Approved]

- **0:** understand requirements; project docs; record decisions; identify unresolved requirements; Cake parity checklist; engineering and UI/UX standards.
- **1:** initialize monorepo; configure Next.js and NestJS; TypeScript; PostgreSQL + Prisma; shared packages; environment configs; API conventions.
- **2:** brands, domains, markets, branches; staff and customer auth; roles, permissions; store-level isolation; admin layout.
- **3:** products, categories, attributes, variations, customization, add-ons, bundles, translations, media, market pricing.
- **4:** branch inventory, reservations, delivery zones/slots, prep times, restrictions, branch assignment.
- **5:** cart, promotions, coupons, guest/customer checkout, payment integrations, order creation, payment verification.
- **6:** order management, manual orders, production workflows, customers, delivery management, invoices, refunds, notifications.
- **7:** CMS pages, homepage, banners, blogs, SEO Manager, analytics integrations, product feeds, marketing.
- **8:** branding review, design system, homepage, shop, categories, product pages, search, cart, checkout, account, EN/AR, mobile.
- **9:** transactions, reconciliation, financial reports, operational dashboards, advanced analytics, exports.
- **10:** functional, security, performance, SEO, accessibility testing; staging; payment testing; backup verification; production deployment.
- **11:** audit existing sites; verify parity; brand-specific requirements; independent themes; migrate products/variations/customers/orders as appropriate; independent payment accounts; preserve SEO; test and launch.
- **12:** additional brands; international markets; mobile apps; automation; AI capabilities; advanced loyalty; integrations.

## Sequencing notes [Proposed — for owner review]

1. **Phase 8 (storefront design) depends on brand assets**; request assets and a design direction during Phases 1–3 so design is not blocked.
2. **Phase 10 payment work needs CCAvenue account/domain confirmation** early; lead time can be long.
3. Customization-heavy Cake requirements must be exercised against the engine by Phase 3 (test products modeled from the Cake audit) even though Cake launches in Phase 11 — pull a *read-only Cake audit* forward to Phase 0/1 if possible.
4. SEO foundations (slug/URL strategy, hreflang) must be decided before Phase 3 data modeling.
5. Not every admin module ships in the first release; Finance reports, Loyalty, Gift cards, Expenses, Backup management are candidates for post-launch.

See [PROGRESS.md](PROGRESS.md) and [DECISIONS.md](DECISIONS.md).

## Between Phase 7 and Phase 8

Admin interface rebuild ([ADMIN-REBUILD-PLAN](ADMIN-REBUILD-PLAN.md)): built 2026-12-07, awaiting the owner's final review. Phase 8 started on 2026-12-08.
