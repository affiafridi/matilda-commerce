import { Injectable } from '@nestjs/common';
import type { NotificationEvent } from '@matilda/validation';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import { type Tx } from '../admin/brand-access';
import { DEFAULT_ACCENT, type Branding, bodyToText, renderEmailHtml } from './email-layout';
import { type TemplateValues, defaultText, hasDefault, render } from './notification-content';

const platform = { brandIds: [], platform: true } as const;

export interface ComposedEmail {
  subject: string;
  text: string;
  html: string;
}

/**
 * Turns an event, a language and some values into a finished email: the brand's own wording when it
 * wrote some (language before market before brand), else the built-in wording, inside the brand's
 * layout. Used by the outbox and by the account emails that carry a one-time link.
 */
@Injectable()
export class EmailComposer {
  constructor(private readonly prisma: PrismaService) {}

  /** Logo, colour, footer and name of a brand's emails (the platform default when it has none). */
  async branding(brandId: string | null, language: string): Promise<Branding> {
    return withScope(this.prisma.client, platform, async (tx) => {
      const rows = await tx.emailSettings.findMany({
        where: { OR: [{ brandId: brandId ?? null }, { brandId: null }] },
        select: { brandId: true, logoUrl: true, accentColor: true, footerText: true },
      });
      const row = rows.find((r) => r.brandId === brandId && brandId) ?? rows[0];
      const brand = brandId
        ? await tx.brand.findUnique({ where: { id: brandId }, select: { name: true } })
        : null;
      return {
        brandName: brand?.name ?? 'Matilda',
        logoUrl: row?.logoUrl ?? null,
        accent: row?.accentColor ?? DEFAULT_ACCENT,
        footer: row?.footerText ?? null,
        rtl: language === 'ar',
      };
    });
  }

  /** The wording to use for an email event: a saved template, else the built-in text. */
  async wording(
    tx: Tx,
    brandId: string,
    marketId: string | null,
    event: NotificationEvent,
    language: string,
  ): Promise<{ subject: string; body: string }> {
    const found = await tx.notificationTemplate.findMany({
      where: {
        brandId,
        event,
        channel: 'EMAIL',
        status: 'ACTIVE',
        language: { in: [language, 'en'] },
        ...(marketId ? { OR: [{ marketId }, { marketId: null }] } : { marketId: null }),
      },
      select: { subject: true, body: true, language: true, marketId: true },
    });
    const score = (t: (typeof found)[number]) =>
      (t.language === language ? 2 : 0) + (t.marketId === marketId && marketId ? 1 : 0);
    const best = found.sort((a, b) => score(b) - score(a))[0];
    if (best && (best.language === language || !hasDefault(event, language))) {
      return { subject: best.subject ?? '', body: best.body };
    }
    const text = defaultText(event, language);
    return { subject: text.subject, body: text.body };
  }

  /** Finishes a message from its wording. */
  async build(input: {
    brandId: string | null;
    language: string;
    text: { subject: string; body: string };
    values: TemplateValues;
    unsubscribeUrl?: string | null;
    unsubscribeLabel?: string;
  }): Promise<ComposedEmail> {
    const branding = await this.branding(input.brandId, input.language);
    const values: TemplateValues = { brandName: branding.brandName, ...input.values };
    const subject = render(input.text.subject, values);
    return {
      subject,
      text: input.unsubscribeUrl
        ? `${bodyToText(input.text.body, values)}

${input.unsubscribeLabel ?? 'Unsubscribe'}: ${input.unsubscribeUrl}`
        : bodyToText(input.text.body, values),
      html: renderEmailHtml({
        subject,
        bodyTemplate: input.text.body,
        values,
        branding,
        unsubscribeUrl: input.unsubscribeUrl,
        unsubscribeLabel: input.unsubscribeLabel,
      }),
    };
  }

  /** An account email: finds the wording, fills it in. The values may hold a one-time link. */
  async compose(input: {
    brandId: string | null;
    marketId?: string | null;
    event: NotificationEvent;
    language: string;
    values: TemplateValues;
  }): Promise<ComposedEmail> {
    const text = input.brandId
      ? await withScope(this.prisma.client, { brandIds: [input.brandId] }, (tx) =>
          this.wording(
            tx,
            input.brandId as string,
            input.marketId ?? null,
            input.event,
            input.language,
          ),
        )
      : (({ subject, body }) => ({ subject, body }))(defaultText(input.event, input.language));
    return this.build({ ...input, text });
  }
}
