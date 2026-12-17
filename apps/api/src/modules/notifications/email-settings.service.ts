import { Injectable } from '@nestjs/common';
import { z } from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import {
  RoutedMailAdapter,
  type SendingSettings,
  smtpAad,
} from '../../common/mail/smtp-mail.adapter';
import { EncryptionService } from '../../common/security/encryption.service';
import type { EmailSettings } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import { AuditService } from '../audit/audit.service';
import { type AdminActor, assertCan } from '../admin/admin-common';
import { BrandScopedAccess, type Tx } from '../admin/brand-access';
import { isPlatformScope, scopesFor } from '../iam/authorization/scope';
import { EmailComposer } from './email-composer.service';
import { PREVIEW_VALUES } from './notification-content';

const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) =>
  text(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const emailSettingsSchema = z.object({
  enabled: z.boolean(),
  smtpHost: text(255).min(1),
  smtpPort: z.number().int().min(1).max(65535),
  smtpSecure: z.boolean(),
  smtpUsername: optional(255),
  /** Left out or empty keeps the saved password. */
  smtpPassword: z.string().max(500).nullish(),
  fromName: text(120).min(1),
  fromEmail: z.string().trim().toLowerCase().email().max(255),
  replyTo: z.string().trim().toLowerCase().email().max(255).nullish().or(z.literal('')),
  logoUrl: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .refine((v) => !v || /^https?:\/\//i.test(v), 'Use a web address starting with https://'),
  accentColor: z
    .string()
    .trim()
    .nullish()
    .refine((v) => !v || /^#[0-9A-Fa-f]{6}$/.test(v), 'Use a colour like #154D3F'),
  footerText: optional(500),
});
export type EmailSettingsInput = z.infer<typeof emailSettingsSchema>;

export const STAFF_ALERT_EVENTS = [
  'STAFF_NEW_ORDER',
  'STAFF_ORDER_CANCELLED',
  'STAFF_PAYMENT_FAILED',
  'STAFF_REFUND_REQUESTED',
] as const;
export const alertsSchema = z.object({
  alerts: z.array(
    z.object({
      event: z.enum(STAFF_ALERT_EVENTS),
      emails: z.array(z.string().trim().toLowerCase().email().max(255)).max(20),
    }),
  ),
});
export type AlertsInput = z.infer<typeof alertsSchema>;

/** What the screen may see: never the password, only whether one is saved. */
const view = (row: EmailSettings | null) =>
  row
    ? {
        configured: true,
        enabled: row.enabled,
        smtpHost: row.smtpHost,
        smtpPort: row.smtpPort,
        smtpSecure: row.smtpSecure,
        smtpUsername: row.smtpUsername,
        hasPassword: row.smtpPasswordCiphertext !== null,
        fromName: row.fromName,
        fromEmail: row.fromEmail,
        replyTo: row.replyTo,
        logoUrl: row.logoUrl,
        accentColor: row.accentColor,
        footerText: row.footerText,
        lastTestAt: row.lastTestAt?.toISOString() ?? null,
        lastTestOk: row.lastTestOk,
        lastTestError: row.lastTestError,
        updatedAt: row.updatedAt.toISOString(),
      }
    : { configured: false, enabled: false };

/** Short reason for a failed test: enough to fix it, never the password or the full server reply. */
const reasonOf = (e: unknown): string => {
  const message = e instanceof Error ? e.message : 'The server did not accept the message';
  return message.replace(/\s+/g, ' ').slice(0, 250);
};

/**
 * Email settings (SMTP, sender, look) per brand, the platform default for staff emails, the people
 * who receive staff alerts, and a test send. The SMTP password is encrypted, bound to its row, and
 * never leaves the server.
 */
@Injectable()
export class EmailSettingsService extends BrandScopedAccess {
  constructor(
    prisma: PrismaService,
    audit: AuditService,
    private readonly encryption: EncryptionService,
    private readonly mail: RoutedMailAdapter,
    private readonly composer: EmailComposer,
  ) {
    super(prisma, audit);
  }

  // ---------------------------------------------------------------- brand settings

  get(actor: AdminActor, brandId: string) {
    return this.run(actor, brandId, 'email.view', async (tx) =>
      view(await tx.emailSettings.findFirst({ where: { brandId } })),
    );
  }

  save(actor: AdminActor, brandId: string, input: EmailSettingsInput) {
    return this.run(actor, brandId, 'email.manage', async (tx) => {
      const saved = await this.upsert(tx, brandId, input, actor);
      await this.record(
        tx,
        actor,
        brandId,
        'email_settings.update',
        'email_settings',
        saved.id,
        undefined,
        {
          enabled: saved.enabled,
          host: saved.smtpHost,
          port: saved.smtpPort,
          from: saved.fromEmail,
          passwordChanged: !!input.smtpPassword,
        },
      );
      return view(saved);
    });
  }

  async test(actor: AdminActor, brandId: string, to: string) {
    return this.run(actor, brandId, 'email.manage', async (tx) => {
      const row = await tx.emailSettings.findFirst({ where: { brandId } });
      if (!row) throw new ApiException(409, 'EMAIL_NOT_SET_UP', 'Save the email settings first.');
      return this.sendTest(tx, row, to, brandId);
    });
  }

  // ---------------------------------------------------------------- platform default (staff emails)

  private assertPlatform(actor: AdminActor, permission: string): void {
    assertCan(actor.grants, permission, {});
    if (!scopesFor(actor.grants, permission).some(isPlatformScope)) {
      throw new ApiException(403, 'FORBIDDEN', 'This needs access to every brand.');
    }
  }

  getPlatform(actor: AdminActor) {
    this.assertPlatform(actor, 'email.view');
    return withScope(this.prisma.client, { brandIds: [], platform: true }, async (tx) =>
      view(await tx.emailSettings.findFirst({ where: { brandId: null } })),
    );
  }

  savePlatform(actor: AdminActor, input: EmailSettingsInput) {
    this.assertPlatform(actor, 'email.manage');
    return withScope(this.prisma.client, { brandIds: [], platform: true }, async (tx) => {
      const saved = await this.upsert(tx, null, input, actor);
      await this.audit.record(tx, {
        action: 'email_settings.update',
        targetType: 'email_settings',
        targetId: saved.id,
        actor: { type: 'STAFF', id: actor.staffId },
        after: {
          platform: true,
          enabled: saved.enabled,
          host: saved.smtpHost,
          from: saved.fromEmail,
        },
      });
      return view(saved);
    });
  }

  testPlatform(actor: AdminActor, to: string) {
    this.assertPlatform(actor, 'email.manage');
    return withScope(this.prisma.client, { brandIds: [], platform: true }, async (tx) => {
      const row = await tx.emailSettings.findFirst({ where: { brandId: null } });
      if (!row) throw new ApiException(409, 'EMAIL_NOT_SET_UP', 'Save the email settings first.');
      return this.sendTest(tx, row, to, null);
    });
  }

  // ---------------------------------------------------------------- shared

  private async upsert(
    tx: Tx,
    brandId: string | null,
    input: EmailSettingsInput,
    actor: AdminActor,
  ) {
    const existing = await tx.emailSettings.findFirst({ where: { brandId } });
    const data = {
      enabled: input.enabled,
      smtpHost: input.smtpHost,
      smtpPort: input.smtpPort,
      smtpSecure: input.smtpSecure,
      smtpUsername: input.smtpUsername ?? null,
      fromName: input.fromName,
      fromEmail: input.fromEmail,
      replyTo: input.replyTo ? input.replyTo : null,
      logoUrl: input.logoUrl ? input.logoUrl : null,
      accentColor: input.accentColor ? input.accentColor.toUpperCase() : null,
      footerText: input.footerText ?? null,
      updatedByStaffId: actor.staffId,
    };
    if (
      input.enabled &&
      input.smtpUsername &&
      !input.smtpPassword &&
      !existing?.smtpPasswordCiphertext
    ) {
      throw new ApiException(422, 'VALIDATION_FAILED', 'Enter the SMTP password.', [
        { path: 'smtpPassword', message: 'Enter the SMTP password' },
      ]);
    }
    const row = existing
      ? await tx.emailSettings.update({ where: { id: existing.id }, data })
      : await tx.emailSettings.create({ data: { ...data, brandId } });
    if (input.smtpPassword) {
      return tx.emailSettings.update({
        where: { id: row.id },
        data: {
          smtpPasswordCiphertext: this.encryption.encrypt(input.smtpPassword, smtpAad(row.id)),
        },
      });
    }
    return row;
  }

  private async sendTest(tx: Tx, row: EmailSettings, to: string, brandId: string | null) {
    const settings: SendingSettings = {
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
    let error: string | null = null;
    try {
      const mail = await this.composer.build({
        brandId,
        language: 'en',
        text: {
          subject: 'Test email from {{brandName}}',
          body: 'This is a test email from {{brandName}}.\nIf you can read this, your email settings work.',
        },
        values: {},
      });
      await this.mail.transportFor(settings).sendMail({
        from: { name: settings.fromName, address: settings.fromEmail },
        replyTo: settings.replyTo ?? undefined,
        to,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      });
    } catch (e) {
      error = reasonOf(e);
    }
    await tx.emailSettings.update({
      where: { id: row.id },
      data: { lastTestAt: new Date(), lastTestOk: error === null, lastTestError: error },
    });
    return { ok: error === null, error };
  }

  // ---------------------------------------------------------------- staff alerts

  alerts(actor: AdminActor, brandId: string) {
    return this.run(actor, brandId, 'email.view', async (tx) => {
      const rows = await tx.staffAlertRecipient.findMany({
        where: { brandId },
        orderBy: { createdAt: 'asc' },
      });
      return {
        alerts: STAFF_ALERT_EVENTS.map((event) => ({
          event,
          emails: rows.filter((r) => r.event === event).map((r) => r.email),
        })),
      };
    });
  }

  saveAlerts(actor: AdminActor, brandId: string, input: AlertsInput) {
    return this.run(actor, brandId, 'email.manage', async (tx) => {
      const before = await tx.staffAlertRecipient.findMany({ where: { brandId } });
      await tx.staffAlertRecipient.deleteMany({ where: { brandId } });
      const data = input.alerts.flatMap((a) =>
        [...new Set(a.emails)].map((email) => ({ brandId, event: a.event, email })),
      );
      if (data.length > 0) await tx.staffAlertRecipient.createMany({ data });
      await this.record(
        tx,
        actor,
        brandId,
        'staff_alerts.update',
        'staff_alert_recipient',
        brandId,
        {
          count: before.length,
        },
        { count: data.length },
      );
      return this.alerts(actor, brandId);
    });
  }

  // ---------------------------------------------------------------- preview of the finished page

  async previewHtml(
    actor: AdminActor,
    brandId: string,
    subject: string,
    body: string,
    language: string,
  ) {
    assertCan(actor.grants, 'notifications.manage', { brandId });
    const mail = await this.composer.build({
      brandId,
      language,
      text: { subject, body },
      values: PREVIEW_VALUES,
    });
    return { subject: mail.subject, html: mail.html, text: mail.text };
  }
}
