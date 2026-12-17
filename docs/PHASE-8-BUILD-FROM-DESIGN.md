# Phase 8: building the approved design

**Status: [Approved] (owner, 2026-12-08). Steps 0 to 7 are built (delivery date and time on the product page excepted); the owner reviews Home, Shop, Product, Cart and Checkout.** Written 2026-12-08 after the owner finished the version 2 mockups.

## Rules [Approved]

- The storefront matches the mockups in `docs/design/storefront-mockups/` pixel for pixel: `home-v2`, `shop`, `product`, `cart`, `checkout`, `thank-you`, `account`, plus `v2/`.
- No redesign. Small additions only where a real function needs a screen or control the mockups lack, in the same style.
- Where the design shows something with no function behind it, say so; build it now or later as the owner decides.

These mockups replace `refined.html` as the design reference. The header, home page and footer built in steps 8.1 and 8.2 follow the older design and are redone.

## How "pixel for pixel" is checked

1. Move the mockup stylesheets into the Flower theme as they are; do not rewrite them.
2. Build each page from the mockup markup, with real data from the API.
3. Screenshot mockup and real page side by side at 1366 and 375 wide, English and Arabic, and fix differences.
4. Expected differences come only from data: real names, prices, photos, counts and slots.

## We have it (connect only)

- Brand context, header and footer menus, home content and banners
- Categories, collections, product list, search, price and attribute filters, filter counts
- Sorting: featured, newest, price low and high
- Product page data: photos, sizes (variations), prices, add-on groups
- Cart with add-on quantities and a note per line; coupon
- Delivery areas (emirate, city, area), time slots with cut-off and capacity, zone fees
- Checkout: recipient, address, date and slot, card message, anonymous gift, instructions
- Cash on delivery
- Guest order lookup, customer orders
- Register, sign in, sign out, forgot and reset password, email verification

## Partly there (small backend work)

| Design shows | Missing | Step |
|---|---|---|
| Photos change on hover | Product list returns one photo only | 3 |
| "4 options" on a card | Product list does not return the number of sizes | 3 |
| "Today" badge, "Arrives today" line and switch | No per-product same-day flag in the list | 3 |
| "Most loved" sort | No popularity sort; use "featured" (order set by staff) | 3 |
| Add-on photos | Own add-on items cannot hold a photo; none exist | 4 |
| Add-on − and + | Each item's maximum quantity defaults to 1; set it per item | 4 |
| Add-ons chosen after "Added to your cart" | A cart line's add-ons cannot be changed after adding | 4 |
| Date and time on product page and cart line | The cart stores no date; keep it in the browser and apply it at checkout (one date per order) | 4, 6 |
| "Area" typed at checkout | The API needs an area from the list; becomes a dropdown in the same style | 6 |
| Countdown "Order within 6h" | Take it from the real slot cut-offs | 2 |

## We do not have it

| Design shows | Proposal |
|---|---|
| Card, Apple Pay, Google Pay (CCAvenue) | Step 8; needs CCAvenue test credentials. Until then checkout offers cash on delivery, which needs a small option added to the design |
| Hearts (saved items) | Later (decision D8-06). Hide the hearts at launch, or build now |
| Newsletter sign-up | Later; hide or keep "not open yet" |
| Emails (verify, reset, order) | Needs an email provider |
| Saved addresses | Built (step 9): customer API `/customer/addresses`, account screen |

To confirm while building: category together with "For whom" filtering, colour choice on a product (needs colour sizes in the catalog), flower and size filters (need products tagged), "add a password" on the thank-you page linking the guest order to the new account.

## Not designed yet (small designs in the same style, shown before building)

Search results (reuses the shop page), order tracking, account area (orders, addresses, details), content, blog and contact pages, cookie consent, not found, cash on delivery option.

## Steps

| # | Work | You check |
|---|---|---|
| 0 | Commit the current work as a restore point | |
| 1 | Theme: mockup styles, fonts, icons, shared card, popups, toast | |
| 2 | Header, menus, city picker, footer, home page | Home |
| 3 | Shop, category and search pages; card data in the API | Shop |
| 4 | Product page, zoom, size popup, add-ons window, date and time | Product |
| 5 | Cart, mini cart, gift code, "A little extra" | Cart |
| 6 | Checkout with cash on delivery | Place a test order |
| 7 | Thank you and order tracking | |
| 8 | CCAvenue payment | Needs credentials |
| 9 | Account screens and saved addresses (sign-in, sign-up and password screens built; the account area mockup is waiting for approval) | |
| 10 | Email, SEO, consent, analytics | |
| 11 | Arabic, phone, accessibility, speed, security | Approve the phase |

Reviews (old step 8.10) are not in the new design, so they move to after launch unless the owner wants them.

## Needed from the owner

CCAvenue test credentials; email provider; real prices, areas, fees, slots and cut-offs; add-on photos; confirmation of the trust panel claims (arranged by hand, own drivers across the UAE); policy texts; an Arabic check.
