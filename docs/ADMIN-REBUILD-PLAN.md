# Admin Rebuild Plan

**Status: APPROVED by the owner on 2026-12-07 ("Approve, start A.1"), with decisions DA-01 to DA-07 as recommended. Steps A.1 to A.9 are built. On 2026-12-07 the owner asked for the remaining steps to be done in one go, so the A.2 gate was not held separately; the final owner review is outstanding.** The design was approved on 2026-12-07 (`docs/design/admin-mockups/admin.html`), together with the decision that the admin is English only, left to right ([DECISIONS](DECISIONS.md)).

Labels: **[Approved]** is from the owner; **[Proposed]** needs review; **[Open]** is unresolved.

## 1. Scope [Approved]

Rebuild the look, layout and navigation of the staff admin (`apps/admin`) to match the approved mockup: the new shell (top bar, one brand and branch switcher, a sidebar with 8 sections), the Home work queue, and the new list, detail and edit layouts, applied to every existing screen.

Rules that apply to every step: no screen loses a feature it has today; every API call is still checked by the server for permission and data scope (hiding a menu item is only a convenience); money is shown from integer minor units; no invented data in the real app (the mockup's sample orders and figures are not carried over); WCAG 2.2 AA; works on a phone for the order and production screens.

### Out of scope

The customer storefront (Phase 8). New business features that the API does not support yet (riders app, reports, notifications centre, reviews, gift cards). Arabic for the admin (decided 2026-12-07).

## 2. What exists today and is reused

About 40 working screens with their data loading, forms, validation and drawers (`src/components/*`, about 18,000 lines); the shared kit (`src/components/ui/kit.tsx`, `primitives.tsx`); the scope context (brand, market, branch); permission-based menu filtering (`src/lib/nav.ts`, with tests); TanStack Query, React Hook Form and Zod; Tailwind with the neutral tokens of D2-21; 12 Playwright test files with accessibility checks.

**Approach:** the screens keep their data and form logic. The rebuild replaces the shell, the shared kit and each screen's layout. This keeps the risk low: behaviour already covered by tests stays the same.

## 3. Navigation map [Proposed]

| Section | Pages under it (existing screens) |
|---|---|
| Home | New work queue and today's figures |
| Orders | All orders, New order, Production, Deliveries, Refunds, Documents, Messages |
| Products | All products, Categories, Collections, Tags, Attributes, Media library |
| Inventory | Stock, Transfers, Reservations |
| Customers | Customers |
| Marketing | Promotions and coupons, Campaigns |
| Content | Pages and blog, Blog categories, Banners, Menus and footer |
| Search & SEO | Search checks, Redirects, Product feed and robots, Search settings |
| **Settings** (bottom of the sidebar) | Store: Brands and domains, Markets, Branches, Payments. Delivery: Areas and zones, Fees and methods, Time slots, Restrictions, Branch calendar, Branch assignment, Delivery setup. Team: Employees, Roles and permissions, Audit log. Other: Tracking and cookies, Your account and security |

A section appears only if the person holds a permission for at least one page in it.

## 4. Backend additions [Proposed]

| Addition | Why | Notes |
|---|---|---|
| `GET /api/v1/admin/brands/:brandId/overview?branchId=&date=` | Home needs counts the list APIs can't give cheaply | Read only. Returns orders, sales, average order and same-day share for the day; "needs attention" counts (same-day orders not in production near the cutoff, payments waiting, deliveries without a driver, products without a price); deliveries per slot by state; orders and sales per branch; best sellers for 7 days. Checks `orders.view` and the branch scope of each grant. Integration tests. |
| Delivery area and slot in the order list response | The new order table shows them | Added to the existing list; no new endpoint. |

Global search (Ctrl K) uses the existing order, product and customer list searches; no new endpoint.

## 5. Steps and gates

| Step | Work | Done when |
|---|---|---|
| A.1 Foundations | Tokens, type and spacing from the mockup; rebuilt kit: Button, status Pill, Panel, PageHeader with breadcrumb, DataTable (views, filter chips, row selection, bulk bar, pager), form Field, Save bar for unsaved changes, Empty state, Drawer, Confirm dialog. Remove right-to-left handling from the admin. | Kit unit tests pass; typecheck and lint pass |
| A.2 Shell | Top bar, brand and branch switcher, new sidebar from section 3, Settings hub page, phone menu, Ctrl K search | `nav.ts` tests updated; **review gate: the owner signs in and checks the shell** |
| A.3 Home | Overview API (section 4) and the Home screen | API integration tests; Home shows real data (empty when there are no orders) |
| A.4 Orders | Order list, order details, new order, production, deliveries, refunds, documents, messages | Existing order Playwright tests pass with new selectors |
| A.5 Products | Product list, product editor (sizes and prices table edited in place, save bar), categories, collections, tags, attributes, media | Catalog Playwright tests pass |
| A.6 Inventory | Stock, transfers, reservations | Inventory tests pass |
| A.7 Customers, marketing, content, SEO | All screens in those sections | Their tests pass |
| A.8 Settings and sign-in | Every Settings page; sign in, two-step sign-in, forgot and reset password, invitation | Auth, roles, employees and scope tests pass |
| A.9 Hardening | Accessibility checks on every screen, phone layouts for orders and production, full `pnpm check`, full integration and Playwright runs, docs (ADMIN-PANEL, DESIGN-SYSTEM, PROGRESS, CHANGELOG) | All green; **final review by the owner** |

Per the owner's standing instruction, steps A.1 to A.9 run one after another without waiting for "next", stopping only at the two review gates.

## 6. Decisions needing your approval

| ID | Question | Recommendation |
|---|---|---|
| DA-01 | Rebuild the existing screens' layout but keep their working data and form logic, or rewrite everything from scratch? | Keep the logic, rebuild the layout (lower risk, faster) |
| DA-02 | Navigation map in section 3 | As proposed |
| DA-03 | Who sees sales figures on Home? | Anyone with `orders.view` for that brand or branch, limited to their branches |
| DA-04 | The admin has a dark mode today. Keep it? | Keep it working, restyled to the new design |
| DA-05 | Saved views on the order and product lists | Built-in views now (Needs action, Delivery today, Unpaid, Drafts...); views you save yourself later |
| DA-06 | Notification bell in the top bar | Leave it out until staff notifications exist, rather than show an empty bell |
| DA-07 | Bulk actions on orders | Only actions the API already supports (status changes, printing documents); new ones later |

## 7. Information I need from you (does not block starting)

- What looks broken to you in today's admin, if anything specific (a screenshot or the page name is enough), so it is checked first.
- Whether production and delivery staff mostly use phones or tablets.

## 8. Risks

- **Large change:** about 40 screens. Mitigated by keeping the data logic and running the existing Playwright tests after each step.
- **Test selectors:** many Playwright tests find elements by text and role; renamed menu items need updated tests in the same step.
- **Overview query speed:** the Home figures are computed per request; they are measured on realistic order volumes in A.9, and cached for a short time per brand and branch if needed.

## 9. As built (2026-12-07)

Differences from the plan and mockup:

- No bulk actions or row selection on the order list (DA-07): the API has no bulk status or bulk print action yet.
- The product list has no thumbnails, sizes, colours or price columns: the list API does not return them, and section 4 planned no such addition.
- The product editor keeps its tabs. Prices are one table edited in place with the save button kept in view; there is no floating "unsaved changes" bar.
- No collapse button on the sidebar and no "Sales channels" link (no storefront yet).
- "Needs your attention" counts orders due today that are not started, without a cutoff time.
- Overview query speed has not been measured on realistic order volumes (section 8): the development database has no orders.
- Of the built-in views in DA-05, "Needs action" is not offered: no single list filter means it. Home's "Needs your attention" covers that need.
- Home and the order list follow the chosen brand and branch, not a chosen market. This matters only once a brand has a second market.
