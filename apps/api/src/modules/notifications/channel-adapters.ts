import { Injectable } from '@nestjs/common';
import type { NotificationChannel } from '@matilda/validation';
import { MailPort } from '../../common/mail/mail.port';

/** One rendered message ready to leave through a channel. */
export interface OutgoingMessage {
  event: string;
  recipient: string | null;
  subject: string;
  body: string;
  /** The finished page for email; absent for other channels. */
  html?: string;
  brandId?: string;
}

/**
 * A delivery channel (D6-12). Adapters only deliver; consent, templates, retries and the log belong
 * to the service. Returns the provider's own reference when it gives one.
 */
export abstract class ChannelAdapter {
  abstract readonly channel: NotificationChannel;
  abstract send(message: OutgoingMessage): Promise<string | null>;
}

/** Email goes through the mail port (the console adapter until a provider is chosen). */
@Injectable()
export class EmailChannelAdapter extends ChannelAdapter {
  readonly channel = 'EMAIL';

  constructor(private readonly mail: MailPort) {
    super();
  }

  async send(message: OutgoingMessage): Promise<string | null> {
    if (!message.recipient) throw new Error('An email needs an address');
    await this.mail.send({
      to: message.recipient,
      subject: message.subject,
      text: message.body,
      html: message.html,
      brandId: message.brandId,
      queued: true,
      template: `notification.${message.event.toLowerCase()}`,
    });
    return null;
  }
}

/** In-app messages are the job row itself: sending only means it is now readable in the inbox. */
@Injectable()
export class InAppChannelAdapter extends ChannelAdapter {
  readonly channel = 'IN_APP';

  send(): Promise<string | null> {
    return Promise.resolve(null);
  }
}
