# Order and Production Management

## Order sources [Approved]

Website; WhatsApp; telephone; walk-in; manually created; future external integrations. Source is recorded on every order.

## Capabilities [Approved]

Order creation and editing; status management; payment, production and fulfillment statuses; branch assignment; production staff assignment; order notes; customer instructions; product customization details; activity timeline; source tracking; invoices and receipts; cancellation; refunds; partial and advance payments; delivery assignments; notifications; order tracking; filtering; bulk operations; export; reporting.

## Separate status dimensions, controlled transitions [Approved + Proposed]

Never allow arbitrary status changes. Each dimension is a state machine with permitted transitions, required permissions, and audit/timeline entries.

| Dimension | Proposed states |
|---|---|
| Order | draft → pending_payment → confirmed → in_progress → completed; cancelled; (on_hold) |
| Payment | unpaid → pending → partially_paid → paid → partially_refunded → refunded; failed; (cod_pending) |
| Production | queued → assigned → in_preparation → ready → (quality_check); rework |
| Fulfillment | unassigned → assigned → out_for_delivery → delivered; failed_delivery; returned; (pickup_ready → picked_up) |

State names and transitions are **[Proposed]** and must be finalized in design review. [Phase 5] The order, payment, fulfillment, payment-attempt and cart machines are implemented (shared contract `commerce.ts` and database triggers, kept identical by a test); the production dimension arrives in Phase 6.

## Snapshots [Approved]

Order items store product name, variation, options, add-ons, prices, discounts, taxes, delivery fee, applied promotions, delivery address, and branch at order time. Later catalog/price changes never alter historical orders.

## Manual orders [Approved]

Order Coordinator creates orders for WhatsApp/phone/walk-in using the same backend pricing, availability and delivery validation as the website (with permissioned overrides, e.g., custom price/discount, audited). Payment may be recorded as COD, manual, advance or partial.

## Production [Approved]

Production staff get a **focused interface**: only assigned orders and preparation requirements (item, options, message text, reference images, deadline/slot, notes), status updates, and no unrelated customer/financial data. Production capacity and prep times feed [DELIVERY](DELIVERY.md) availability.

## Branch handling [Approved]

Auto-assignment and manual assignment/transfer between eligible branches; every order retains brand, market and fulfillment branch.

## Documents

Invoices/receipts per market requirements (numbering, VAT/tax invoice rules for UAE — **[Open]** to confirm), PDF generation approach **[Open]**.

## Refunds and cancellation

Cancellation rules by status and production stage; refunds through [PAYMENTS](PAYMENTS.md) on the original merchant config; `refunds.create` vs `refunds.approve` separation ([ROLES-AND-PERMISSIONS](ROLES-AND-PERMISSIONS.md)).

## Open

Edit rules after payment/production start; order-number format per market; cancellation fees; partial fulfillment; returns for perishable goods.

## Order management API (Phase 6 step 6.3, implemented)

- **Scope:** every order call checks the permission over the order's own market and branch, not only the brand. A grant limited to a market or branch sees and changes only those orders; an order with no branch yet is visible only to grants not limited to a branch. An order the actor cannot see is "not found"; one they can see but may not change is "forbidden".
- **Actions:** internal notes (permission `orders.edit`), the combined timeline (status history plus staff actions), hold and resume with a mandatory reason (`orders.edit`; resume returns to confirmed, or in progress once production started), branch assignment for an order with no branch (`orders.assign`; a move of an order that has a branch is an amendment, step 6.5, because stock and the slot are held there), rider assignment or change before departure (`delivery.assign`; the rider must be an active staff member holding `delivery.update` at the order's branch), and delivery updates (`delivery.update`: the assigned rider moves their own trip; cancelling is a dispatcher action).
- **Effects:** the delivery assignment moves the order's fulfillment status (assigned, out for delivery, delivered, failed delivery, back to unassigned); a delivered order that is in progress becomes completed. Each action writes a timeline entry and an audit row (notes are audited without their text), and the database triggers still enforce the machines.
- **Not yet:** editing and cancelling (6.5), production tasks and the production status of the order (6.6), refunds (6.8), documents (6.9).

## Manual orders (Phase 6 step 6.4, implemented)

- **Same path as the website:** a staff member with `orders.create` over the market posts the lines, contact, address, delivery day and slot, an optional customer and coupon, a source (WhatsApp, phone, walk-in or manual) and an idempotency key. The lines are priced by the engine, the day and slot must be offered by the availability service, the fee comes from the zone, and stock and one slot place are held at the slot's branch. The total is always the server's. The order is unpaid; payment is then recorded with the existing payment routes, which confirm the hold.
- **Recorded:** the order stores its source and the staff member who created it; the status history shows the actor; an audit row (`order.create_manual`) is written. The hold is anchored to a technical cart nobody can open, so payment, expiry and cancellation need no special case; an unpaid manual order expires with its hold like any other.
- **Overrides (D6-03):** a replacement delivery fee (zero waives it) and an extra discount on the goods, shared across the lines, so tax and totals stay consistent. Both need `orders.override_price` (sensitive), a written reason, an internal order note and the audit row. An override never lifts a delivery or minimum-order problem. A custom price for one item is entered as the extra discount.
- **Not yet:** overriding delivery restrictions (area, slot, stock) is not offered; a manual order cannot be priced below zero.

## Cancellation and amendments (Phase 6 step 6.5, implemented in part)

- **Cancel** (`orders.cancel`, mandatory reason, D6-06): allowed while the order is pending payment, confirmed, in progress or on hold, and refused once it is out for delivery or delivered. Open production tasks and a rider who has not left are cancelled; promotion and coupon use is given back; the hold is released; a confirmed sale returns its slot place and, when production has not started, its stock through a RETURN movement (the returned quantity is sold minus already returned, so it is never returned twice). After production started the stock is not put back, and the audit row says so. Money paid is not moved: the answer carries `refundDueMinor` so a refund can be requested (step 6.8). Any cancellation fee is a manual finance decision.
- **Amend details** (`orders.edit`, mandatory reason, D6-04): contact, recipient, address text, gift message, instructions, until production starts. It is a recorded revision with the same totals, the lines and promotions carried to the new revision, a timeline entry and an audit row (field names only, no personal data). The database refuses any other change to a placed order.
- **Not yet:** an amendment that changes the lines, the delivery day or slot (repricing, hold adjustment, amount due or credit) is not built; it needs a separate step. A committed reservation cannot be changed in the database, so the cancel service is the only caller of the sale reversal and runs it once per cancellation.

## Production (Phase 6 step 6.6)

- **Planning.** When payment confirms an order (cash on delivery, a manual payment, an online payment) and when staff assign a branch to a confirmed order, one task is created per product line of the current revision whose product has a preparation time. The task belongs to the order's branch and is due at the slot start (in the market's timezone) minus the preparation time; an order with no slot is due at confirmation. The instructions copy the chosen options, the card message and the order notes, never prices. A 60-second sweep plans orders confirmed in the last three days that still have no task (the backstop for a failed plan), and `POST .../production/orders/:orderId/plan` does it on demand. Planning twice never duplicates a task.
- **Board and focused view** (`production.view`, filtered to the actor's market and branch like orders). The view carries the order number, status, delivery day and slot, method, card message, item name, SKU, quantity, options, add-ons, bundle items, due time and instructions. It never carries prices, totals, payment, the customer, the recipient or the address (D6-05).
- **Status** (`production.update`): in preparation, quality check, ready, rework (reason required). The machine and the database refuse any other move. The first start moves the order from confirmed to in progress. Work is refused while the order is on hold or closed, and the database refuses the start of preparation until the order is paid as much as the market's policy asks (409). The order's production started and ready times follow the tasks.
- **Assignment** (`production.assign`): to an active person who holds `production.update` over the order's market and branch, only before the task starts; null returns it to the queue. Both actions write the timeline and the audit log.

## Delivery management (Phase 6 step 6.7)

- **Assignment, out for delivery, delivered, failed** were built in step 6.3 (each retry is a new numbered attempt). Step 6.7 adds the reads and the remaining states.
- **Dispatcher board** (`delivery.view`): assignments within the actor's market and branch, by delivery day and slot, filtered by branch, day, status or rider; cancelled ones are hidden unless asked for.
- **Rider list** (`delivery.update`): only the caller's own open trips (assigned or out for delivery) with the recipient's name and phone, the address, the instructions, the slot and, for cash on delivery orders, the amount and currency to collect (D6-07). No other order data is shown.
- **Production gate:** a delivery cannot go out, and pickup cannot be made ready, while a production task of the order is not ready (409).
- **Returned** (`delivery.assign`, reason required): a failed delivery that will not be retried becomes returned. The order stays open; staff decide on a new attempt, a cancellation or a refund.
- **Pickup** (`delivery.update`): ready for pickup (needs a branch, no rider assigned, production finished), then picked up, which completes an order that was in progress. There is no pickup delivery method in the catalog yet, so staff use this action for any order the customer collects.

## Refunds (Phase 6 step 6.8)

- **Request** (`refunds.create`, checked against the order's market and branch): an amount, a reason and an idempotency key. The same key asks once; the same key with another amount is refused. The refund copies the original payment's configuration version and currency. The database refuses requests that, with refunds already open or completed, exceed the amount paid (409 `REFUND_EXCEEDS_PAID`); an order with nothing paid has nothing to refund.
- **Approval** (`refunds.approve`): never by the person who asked (403 `REFUND_SELF_APPROVAL`). When the amount is above the market's second-approval threshold (`order_policy.refund_second_approval_minor`, the market row first, then the brand default), the first approval is recorded and the refund stays requested until a different person approves as well. Decisions are conditional updates, so two approvers acting together cannot both decide. Rejection needs a reason and frees the money for a new request.
- **Processing** (`refunds.approve`): only an approved or failed refund. Cash on delivery and manual refunds are paid by finance and recorded with a reference (nothing is sent to a provider). An online refund claims the row first, calls the provider through the port with the original payment's configuration version and the original confirmed attempt, and records COMPLETED or FAILED (retry allowed). When the provider is not available yet (CCAvenue before step 5.10) the call fails with 501 and the refund stays approved. A completed refund adds to the payment's refunded total (database trigger) and moves the payment and the order to partly refunded or refunded.
- **Records:** every step writes the order timeline and the audit log. Refunds are never deleted. The notification events (requested, completed) arrive with step 6.10 and the credit note with step 6.9.
- **Known limits:** a provider call that succeeded but could not be recorded leaves the refund in processing for finance to reconcile (a reconciliation sweep arrives with the CCAvenue step); the refund itself never changes the order's status, and returning goods is a separate staff step.

## Customers and the customer order API (Phase 6 step 6.11)

- **Staff list and profile** (`customers.view` over the whole brand; a market or branch grant is not enough, because a customer belongs to the brand). The list shows email, name, phone, status, sign-in and order counts (cancelled and draft orders not counted). The profile adds language, marketing consent, notification switches, internal notes (`customers.notes`) and the customer's orders, but only those the staff member may see by `orders.view` in their own market and branch. Editing (`customers.edit`) covers name, phone and language; the email is the customer's identity. Audit rows list the fields changed, never their values. Password hashes, sessions and tokens are never selected.
- **Customer order API (D6-13).** Signed-in customers read only their own placed orders under `/customer/orders` (brand from the host, session cookie of that brand). The view carries lines, totals, the delivery day and slot, the gift message, paid and refunded amounts and a progress list of status changes; it never carries staff, riders, notes, internal reasons, branch, gateway details or the payment attempts. A guest finds an order with `POST /orders/lookup` (number and email, same-brand origin, 5 per minute); only guest orders can be found that way, and a wrong email, an unknown number, an order of a signed-in customer and another brand all answer the same 404. Answers are never cached.
- **Messages.** The customer's in-app inbox (worded from the template each message was queued with), mark as read, and the two channel switches (email, in-app).
- **Safety fix found by the tests:** an order filter built from a permission nobody holds is now an explicit "nothing" instead of an empty OR, which the database layer treats as "everything".

## Documents (Phase 6 step 6.9)

Built with standard defaults because the owner has not yet given the UAE invoice rules ("go with standard things, later we will see", 2026-12-01). Everything below is meant to be reviewed.

- **Kinds and numbers.** Invoice (one per order), payment receipt (one per received payment), credit note (one per completed refund). Numbers are `INV|RCT|CRN-<order prefix>-<year>-<6 digits>`, taken from the database counter inside the issuing transaction, so there are no gaps and a rolled-back issue wastes no number. The year is the market's local year.
- **Frozen.** The seller, buyer, lines and totals are stored with the document and hashed (SHA-256 of the sorted content). The database refuses any later change or deletion. A credit note names the invoice it relates to.
- **When.** Automatically inside the same transaction as the change: invoice when an order is confirmed (cash on delivery) or first paid (manual or online), receipt when a payment is received, credit note when a refund completes. Staff with `documents.issue` can also issue on request; asking again returns the existing document. Staff-issued documents publish `DOCUMENT_ISSUED`.
- **Page.** Printable HTML (A4, no scripts, nothing external, served with a restrictive content security policy and `no-store`); the browser's "save as PDF" produces the PDF. No PDF library is added because D6-11 needs the owner's approval of a dependency. Every stored value is escaped.
- **Access.** Staff need `documents.view` or `documents.issue` on the order's market and branch; an order they cannot see answers 404. Customers see only the documents of their own orders.
- **Open for the owner.** Legal entity name per brand (the brand's `legalEntityName` is used, else its name), seller address and tax registration number (null for now, and a document is titled "Tax invoice" only once a number exists; adding the fields needs a schema change), wording, layout and language, the VAT rate (still 0 until confirmed), and the PDF library.

## Repricing amendments (Phase 6 step 6.5, completed)

- **Who and when.** `orders.edit` over the order's market and branch. Only an order still **waiting for payment** with **no payment record** (typically a manual order not yet paid), before production starts. The owner chose this on 2026-12-01 because a payment's amount is fixed at the order total in the database; a paid or cash-on-delivery order is changed by cancelling it or by refunding.
- **What is sent.** The full new list of lines, the reason, and optionally a new delivery day and slot (the slot must belong to the order's branch; the delivery area stays).
- **What the server does.** Prices the lines again with the pricing engine, checks the day and slot with the availability service, takes the fee from the zone, frees the old hold, takes the new stock and slot hold, then in one transaction writes a new order revision (lines, totals, day, slot) with the before and after totals, the price effect, the reason, a timeline entry and an audit row. If anything fails the old hold is put back and the order is unchanged.
- **Refused.** An order with a payment (409), with a discount, free gift or staff price override (they would have to be re-decided or would be lost silently; create a new order instead), whose hold has ended, or whose lines now earn an automatic discount.
- **Known limits.** A day or slot change on a paid order is not supported yet. The old hold is freed before the new one is taken, so the order's own hold never blocks it; two staff repricing the same order at the same moment is caught by a revision check, and the loser's hold is restored.
