import { Injectable } from '@nestjs/common';
import type { ServerEventTarget } from '@matilda/validation';

/** A purchase as it is reported. Contact details only ever leave as SHA-256 hashes (D7-09). */
export interface PurchaseEvent {
  eventId: string;
  orderNumber: string;
  value: string;
  currency: string;
  occurredAt: Date;
  visitorId: string;
  emailHash: string;
  phoneHash: string | null;
}

export interface ProviderKeys {
  publicId: string;
  secret: string;
}

export abstract class ServerEventSender {
  /** Rejects when the provider did not accept the event. The message must not contain a key. */
  abstract send(target: ServerEventTarget, event: PurchaseEvent, keys: ProviderKeys): Promise<void>;
}

const TIMEOUT_MS = 10_000;

/** Calls the GA4 Measurement Protocol and the Meta Conversions API. */
@Injectable()
export class HttpServerEventSender extends ServerEventSender {
  async send(target: ServerEventTarget, event: PurchaseEvent, keys: ProviderKeys): Promise<void> {
    const { url, body } = target === 'GA4' ? ga4(event, keys) : meta(event, keys);
    let status: number;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: 'error',
      });
      status = res.status;
    } catch {
      // The original error may quote the address, which for GA4 carries the secret.
      throw new Error('The provider could not be reached');
    }
    if (status >= 300) throw new Error(`The provider answered HTTP ${status}`);
  }
}

function ga4(event: PurchaseEvent, keys: ProviderKeys) {
  const query = new URLSearchParams({ measurement_id: keys.publicId, api_secret: keys.secret });
  return {
    url: `https://www.google-analytics.com/mp/collect?${query}`,
    body: {
      client_id: event.visitorId,
      timestamp_micros: event.occurredAt.getTime() * 1000,
      events: [
        {
          name: 'purchase',
          params: {
            transaction_id: event.orderNumber,
            value: Number(event.value),
            currency: event.currency,
          },
        },
      ],
    },
  };
}

function meta(event: PurchaseEvent, keys: ProviderKeys) {
  return {
    url: `https://graph.facebook.com/v21.0/${encodeURIComponent(keys.publicId)}/events`,
    body: {
      access_token: keys.secret,
      data: [
        {
          event_name: 'Purchase',
          event_time: Math.floor(event.occurredAt.getTime() / 1000),
          event_id: event.eventId,
          action_source: 'website',
          user_data: {
            em: [event.emailHash],
            ...(event.phoneHash && { ph: [event.phoneHash] }),
          },
          custom_data: {
            value: Number(event.value),
            currency: event.currency,
            order_id: event.orderNumber,
          },
        },
      ],
    },
  };
}
