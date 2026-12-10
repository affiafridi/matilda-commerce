export interface MailMessage {
  to: string;
  subject: string;
  /** Plain-text body. May contain one-time links; adapters must treat it as sensitive. */
  text: string;
  /** The same message with the shop's layout, when it was composed from a template. */
  html?: string;
  /** Whose email settings send it. Without one, the platform default is used. */
  brandId?: string | null;
  /** True for messages the outbox retries: a failure to send is reported, not swallowed. */
  queued?: boolean;
  /** Used for audit/log correlation only (e.g. "staff.invite"). */
  template: string;
}

/**
 * Outbound email port. The routed adapter sends through the brand's SMTP settings, or the console
 * adapter when none are switched on (development and tests).
 */
export abstract class MailPort {
  abstract send(message: MailMessage): Promise<void>;
}
