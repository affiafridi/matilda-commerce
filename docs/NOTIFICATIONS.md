# Notifications and Integrations

## Channels [Approved]

Email; WhatsApp; SMS; in-app; future push notifications.

## Events [Approved]

Registration; password reset; order confirmation; payment confirmation; failed payments; production updates; delivery updates; order cancellation; refund confirmation; abandoned carts; marketing campaigns. [Proposed] also: low-stock and new-order alerts to staff, delivery assignment to riders.

## Design [Proposed]

- Event → rule → channel(s) → template pipeline; domain modules publish events, the notifications module resolves recipients, consent/preferences, template (**brand + market + language** specific), and enqueues a BullMQ job per channel.
- Provider adapters per channel (interface like payments) with retries, backoff, dead-letter, delivery status webhooks, and idempotency keys to avoid duplicate sends.
- Templates editable in admin (Notification templates module) with variables, preview, versioning; RTL-safe Arabic templates.
- Transactional vs marketing separation; **marketing requires consent**; respect customer notification preferences; unsubscribe handling.
- Notification log per recipient/event for support and audit; no sensitive data beyond need.

## WhatsApp [Open]

WhatsApp Business API provider and template-approval process (Meta-approved templates for outbound business-initiated messages); per-brand numbers. The live Flowers site uses a phone number and WhatsApp click-to-chat links (observed in text-only fetch; requires verification) — inbound WhatsApp orders are handled manually via manual order entry ([ORDER-MANAGEMENT](ORDER-MANAGEMENT.md)), automation is future.

## Planned integrations [Approved list]

CCAvenue ([PAYMENTS](PAYMENTS.md)); WhatsApp Business API; Google Maps or approved mapping provider ([DELIVERY](DELIVERY.md)); email providers; SMS providers; Google Analytics, Merchant Center, Search Console ([SEO](SEO.md)); Meta advertising tools; future mobile apps; future external order management systems. Specific providers for email/SMS are **[Open]**.

## Security

Webhook signature verification; provider credentials stored like payment secrets ([SECURITY](SECURITY.md)); rate limits on OTP/SMS to prevent abuse and cost attacks.

## Built in Phase 6 step 6.10 [Approved: D6-12]

- **Outbox.** Order, payment, production, delivery and refund code calls `NotificationsService.publish` inside its own transaction, so a message exists exactly when the change it announces was committed, and rolls back with it. The idempotency key is the event, the order and an occurrence key (a receipt, an assignment, a refund), so repeating a call queues nothing twice.
- **Events published today:** order confirmed, payment received, payment failed (online), order cancelled, production started, order ready (all tasks ready, or ready for pickup), out for delivery, delivered or picked up, delivery failed, refund requested, refund completed. Document issued arrives with step 6.9.
- **Recipients and channels.** Email to the order's contact address; in-app for a signed-in customer. A customer who switched a channel off in their preferences gets nothing on it. Everything here is transactional; marketing needs consent and is Phase 7. WhatsApp and SMS wait for a provider: adding one means one channel adapter and no change elsewhere.
- **Templates.** Per brand, optionally per market, per language, per channel; versioned (a saved version is never edited, a new one replaces the live one). A message uses the customer's language before the market, and the market before the brand-wide one, then English. Without a template the built-in plain English wording is used. Only these values may be used in a template: customerName, orderNumber, total, deliveryDate, amount, reason; anything else is refused when saving. The admin preview uses sample values.
- **Dispatch.** The 60-second commerce sweep sends what is due. Each message is claimed before sending (two dispatchers never send twice), failures retry after 1 minute, 5 minutes, 30 minutes, 2 hours and 2 hours, and after five attempts the message is dead for staff to look at in the log. Email goes through the mail port, which is still the console adapter until the owner chooses an email provider.
- **Log and privacy.** `GET .../notifications/log` (`notifications.view`) shows each message with its status, attempts and last error, the recipient masked. Finished email messages lose their address and values after 30 days; the log line stays. Messages are never deleted.
- **Known limits:** a message stuck in sending (the server stopped mid-send) is not picked up again by itself; the customer's in-app inbox reading and preferences endpoints arrive with step 6.11; the email provider and sender addresses per brand are open decisions.

## Email module (2026-12-09)

- Sending: `RoutedMailAdapter` picks the brand's enabled SMTP settings, else the platform default, else logs to console (dev). Queued messages throw when nothing is configured in production so the outbox retries.
- Look: `email-layout.ts` builds the HTML and text; `EmailComposer` finds the wording (template, else built-in EN/AR) and the brand's branding.
- Account emails are sent directly (not queued) through the composer; order and staff-alert emails go through the outbox.
- Staff alerts: `staff_alert_recipient` per brand and event; `publish` adds one job per address.
- API: `GET/PUT /admin/brands/:id/email/settings`, `POST .../settings/test`, `GET/PUT .../alerts`, `POST .../preview`; `GET/PUT /admin/email/platform`, `POST /admin/email/platform/test` (all-brand access).
- Not yet: WhatsApp, SMS, low-stock alert.
