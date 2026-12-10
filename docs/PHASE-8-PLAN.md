# Phase 8 Plan: Matilda Flower Storefront

**Status: APPROVED by the owner on 2026-12-08, with D8-01 to D8-08 as recommended. Steps 8.1 and 8.2 are built and await the owner's review of the look.**

Owner direction (2026-12-08): focus on Matilda Flower only and complete it with all features; Matilda Cake and Cookies by Matilda follow.

Labels: **[Approved]** is from the owner; **[Proposed]** needs review; **[Open]** is unresolved.

## 1. Goal [Approved]

A shopper can find flowers, choose a delivery date and time, pay, and follow the order, in English or Arabic, mainly on a phone. Design direction: `docs/design/storefront-mockups/refined.html`; account pages: `account.html`; logo and branding from matildaflower.com.

One codebase for all brands. Nothing flower-specific goes into the engine or shared logic; the Flower look lives in a theme.

## 2. What already exists

Public APIs for brand context, catalog (list, search, filters, product), content (home, pages, blog, menus, banners), SEO (meta, redirects, sitemaps, robots, feed), delivery areas and availability, cart and coupon, checkout, cash on delivery, customer sign-in and registration, customer orders and guest lookup, consent and unsubscribe. `apps/storefront` is only a status page.

## 3. Missing behind the website [Proposed]

| Gap | Why it matters | Step |
|---|---|---|
| Saved addresses API (the table exists) | Required at checkout and in the account | 8.9 |
| Product reviews (nothing exists) | The current site shows ratings | 8.10 |
| Card payment, CCAvenue (step 5.10) | Online payment | 8.8 |
| Real email service | Verification, password reset and order emails | 8.11 |

## 4. Pages

Home; category, collection and search results with filters; product; bag; checkout; order confirmation; order tracking; account (sign in, register, password, orders, addresses, details); content pages, blog; contact; not found.

## 5. Technical approach [Proposed]

- Next.js App Router, server-rendered with cached public data; cache keys include brand, market and language; nothing private is cached.
- Addresses `/{country}/{language}/…`, for example `/ae/en` and `/ae/ar`.
- next-intl for interface text; logical CSS for right-to-left.
- Same-origin proxy to the API, so the cart and sign-in cookies stay first-party.
- Prices, stock, delivery and discounts always come from the API.
- WCAG 2.2 AA; browser tests for the buying flow; speed measured on a phone profile.

## 6. Steps

Each step ends with screens you can open. I continue without waiting, except at the gates.

| Step | Content | Gate |
|---|---|---|
| 8.1 | Foundation: theme, fonts, logo, languages, addresses, header, footer, menus | |
| 8.2 | Home page from the content editor | **You review the look** |
| 8.3 | Category, collection and search pages with filters | |
| 8.4 | Product page: photos, sizes, add-ons, card message, delivery date and time | |
| 8.5 | Bag, mini bag, coupons | |
| 8.6 | Checkout with cash on delivery: recipient, gift message, hidden sender, slot | **You place a test order** |
| 8.7 | Confirmation and order tracking | |
| 8.8 | CCAvenue card payment | Needs test credentials |
| 8.9 | Customer account and saved addresses | |
| 8.10 | Reviews: submit, approve in admin, show ratings | Built, awaiting your review |
| 8.11 | Real email service for account and order messages | Needs provider |
| 8.12 | SEO, sitemaps, redirects, cookie consent, analytics | |
| 8.13 | Arabic and right-to-left pass, phone, accessibility, speed, security | **You approve the phase** |

## 7. Decisions [Approved 2026-12-08]

| ID | Question | Recommendation |
|---|---|---|
| D8-01 | Where is the delivery date chosen? | On the product page, as on the current site, and changeable at checkout |
| D8-02 | Languages at launch | Build both; publish Arabic only after a native speaker checks it |
| D8-03 | Guest checkout | Allowed |
| D8-04 | Reviews | Only from customers who bought; staff approve before they show |
| D8-05 | Bringing old reviews, customers and orders across | Decide in Phase 10, after seeing the exports |
| D8-06 | Wishlist, loyalty, gift cards | After launch |
| D8-07 | WhatsApp | Click-to-chat link at launch; automated messages later |
| D8-08 | Filtering products by delivery date and area | After launch |

## 8. What I need from you

None of these blocks steps 8.1 to 8.7.

1. CCAvenue test credentials and the registered domain.
2. Which email service to use.
3. Real prices, delivery areas, fees, time slots, cut-off times and branch hours.
4. VAT rate and UAE invoice rules.
5. Policy texts: delivery, returns and refunds, privacy, terms.
6. Contact and WhatsApp numbers.
7. Someone to check the Arabic.

## 9. After Phase 8, still for Matilda Flower

- **Phase 9:** finance and operations reports.
- **Phase 10:** database and security testing, staging, hosting, backups, redirects from the old site, launch.

Matilda Cake and Cookies (Phase 11) start after the Flower launch.

## 10. Risks

- Old website addresses must redirect to new ones, or search ranking drops.
- Card payment approval for the new site can take weeks; ask CCAvenue early.
- Missing Arabic product text would show English on Arabic pages.
