import { Inject, Injectable, Logger } from '@nestjs/common';
import { type Transporter, createTransport } from 'nodemailer';
import { APP_ENV, type Env } from '../../config/env';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import { EncryptionService } from '../security/encryption.service';
import { ConsoleMailAdapter } from './console-mail.adapter';
import { type MailMessage, MailPort } from './mail.port';

const platform = { brandIds: [], platform: true } as const;

/** The binding of an encrypted password to its row, so a ciphertext cannot be moved to another row. */
export const smtpAad = (id: string) => `email-settings:${id}`;

export interface SendingSettings {
  id: string;
  host: string;
  port: number;
  secure: boolean;
  username: string | null;
  password: string | null;
  fromName: string;
  fromEmail: string;
  replyTo: string | null;
  updatedAt: number;
}

/**
 * Sends through the brand's SMTP settings; a brand without its own switched-on settings uses the
 * platform default; with neither, the console adapter takes the message (development and tests).
 * A message from the outbox that cannot be sent throws, so it is retried and shown in the log; a
 * direct account email never throws, so a mail problem cannot reveal whether an account exists.
 */
@Injectable()
export class RoutedMailAdapter extends MailPort {
  private readonly logger = new Logger(RoutedMailAdapter.name);
  private readonly transports = new Map<string, Transporter>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
    private readonly console: ConsoleMailAdapter,
    @Inject(APP_ENV) private readonly env: Env,
  ) {
    super();
  }

  /** The settings that would send for this brand, or null when none are switched on. */
  async settingsFor(brandId: string | null | undefined): Promise<SendingSettings | null> {
    const rows = await withScope(this.prisma.client, platform, (tx) =>
      tx.emailSettings.findMany({
        where: { enabled: true, OR: [{ brandId: brandId ?? null }, { brandId: null }] },
      }),
    );
    const row = rows.find((r) => r.brandId === (brandId ?? null) && brandId) ?? rows[0];
    if (!row) return null;
    return {
      id: row.id,
      host: row.smtpHost,
      port: row.smtpPort,
      secure: row.smtpSecure,
      username: row.smtpUsername,
      password: row.smtpPasswordCiphertext
        ? this.encryption.decrypt(row.smtpPasswordCiphertext, smtpAad(row.id))
        : null,
      fromName: row.fromName,
      fromEmail: row.fromEmail,
      replyTo: row.replyTo,
      updatedAt: row.updatedAt.getTime(),
    };
  }

  transportFor(settings: SendingSettings): Transporter {
    const key = `${settings.id}:${settings.updatedAt}`;
    let transport = this.transports.get(key);
    if (!transport) {
      transport = createTransport({
        host: settings.host,
        port: settings.port,
        secure: settings.secure,
        requireTLS: !settings.secure,
        auth: settings.username
          ? { user: settings.username, pass: settings.password ?? '' }
          : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
      this.transports.set(key, transport);
    }
    return transport;
  }

  async send(message: MailMessage): Promise<void> {
    try {
      const settings = await this.settingsFor(message.brandId);
      if (!settings) {
        // Not sending is fine while developing; in production a queued message must show as failed.
        if (message.queued && this.env.NODE_ENV === 'production') {
          throw new Error('Email sending is not set up yet');
        }
        await this.console.send(message);
        return;
      }
      await this.transportFor(settings).sendMail({
        from: { name: settings.fromName, address: settings.fromEmail },
        replyTo: settings.replyTo ?? undefined,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
    } catch (e) {
      // Never log the message: it may hold a one-time link.
      this.logger.warn(
        `Email "${message.template}" was not sent: ${e instanceof Error ? e.message : 'error'}`,
      );
      if (message.queued) throw e;
    }
  }
}
