import { Injectable } from '@nestjs/common';
import { ApiException } from '../../common/errors/api-exception';
import type { PaymentProvider } from '../../generated/prisma/client';

/** The merchant configuration a provider call runs with; credentials are decrypted just in time. */
export interface ProviderConfig {
  id: string;
  version: number;
  testMode: boolean;
  /** Null for providers that need none (cash on delivery, manual). Never logged, never returned. */
  credentials: Record<string, string> | null;
}

/** What the provider needs to start one payment attempt. */
export interface InitiateInput {
  brandId: string;
  marketId: string;
  orderId: string;
  orderNumber: string;
  /** Always the order total recomputed by the backend, never a client amount. */
  amountMinor: number;
  currency: string;
  /** Our unique reference for the attempt. */
  reference: string;
  /** The brand's own return URL. */
  returnUrl: string;
}

/** Where to send the shopper, or nothing when the payment is settled offline. */
export type InitiateResult =
  | { kind: 'NONE' }
  | { kind: 'REDIRECT'; url: string; method: 'GET' | 'POST'; fields: Record<string, string> };

/** The outcome of server-side verification, normalized across providers. */
export interface VerifiedPayment {
  reference: string;
  providerReference: string | null;
  status: 'SUCCEEDED' | 'FAILED' | 'PENDING';
  amountMinor: number;
  currency: string;
  /** Allow-listed fields only; never card data. */
  summary: Record<string, string | number | boolean | null>;
}

/**
 * A payment provider (docs/PAYMENTS.md). Success is only ever established by `verify` or `status`
 * talking to the provider on the server: never by the browser's return or a client claim.
 * `refund` and `status` always receive the configuration that processed the original payment.
 */
export interface PaymentProviderPort {
  readonly code: PaymentProvider;
  initiate(input: InitiateInput, config: ProviderConfig): Promise<InitiateResult>;
  /**
   * Reads our attempt reference out of a return or callback payload, without trusting it: the
   * reference only finds the attempt (and so the configuration) that `verify` then checks.
   */
  reference(payload: Record<string, string>): string | null;
  verify(payload: Record<string, string>, config: ProviderConfig): Promise<VerifiedPayment>;
  refund(
    payment: { reference: string; providerReference: string | null },
    amountMinor: number,
    config: ProviderConfig,
  ): Promise<{ providerReference: string | null }>;
  status(
    payment: { reference: string; providerReference: string | null },
    config: ProviderConfig,
  ): Promise<VerifiedPayment>;
}

const notSupported = (what: string): ApiException =>
  new ApiException(
    501,
    'PAYMENT_NOT_SUPPORTED',
    `${what} is not available for this payment method`,
  );

/** Cash on delivery and manual payments settle offline: there is nothing to start or verify online. */
abstract class OfflineProvider implements PaymentProviderPort {
  abstract readonly code: PaymentProvider;
  reference(): string | null {
    return null;
  }
  initiate(): Promise<InitiateResult> {
    return Promise.resolve({ kind: 'NONE' });
  }
  verify(): Promise<VerifiedPayment> {
    return Promise.reject(notSupported('Online verification'));
  }
  refund(): Promise<{ providerReference: string | null }> {
    return Promise.reject(notSupported('Online refunds'));
  }
  status(): Promise<VerifiedPayment> {
    return Promise.reject(notSupported('Online status checks'));
  }
}

export class CodProvider extends OfflineProvider {
  readonly code = 'COD';
}

export class ManualProvider extends OfflineProvider {
  readonly code = 'MANUAL';
}

/** Finds the implementation for a provider code; online providers register here (step 5.10). */
@Injectable()
export class PaymentProviders {
  private readonly byCode = new Map<PaymentProvider, PaymentProviderPort>(
    [new CodProvider(), new ManualProvider()].map((p) => [p.code, p]),
  );

  register(provider: PaymentProviderPort): void {
    this.byCode.set(provider.code, provider);
  }

  get(code: PaymentProvider): PaymentProviderPort {
    const found = this.byCode.get(code);
    if (!found) throw notSupported(`Payment by ${code}`);
    return found;
  }
}
