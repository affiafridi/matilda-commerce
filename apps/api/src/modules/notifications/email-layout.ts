import { type TemplateValues, render } from './notification-content';

/** How a shop's email looks. Colours and the logo come from Admin → Email; nothing is invented. */
export interface Branding {
  brandName: string;
  logoUrl: string | null;
  accent: string;
  footer: string | null;
  rtl: boolean;
}

export const DEFAULT_ACCENT = '#1F1E1C';

const escape = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Only web links are made clickable; anything else would be a way to smuggle in other schemes. */
const safeUrl = (url: string): string | null => {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
};

/** A line made only of `[Label](address)` becomes a button; both parts may use values. */
const BUTTON = /^\[([^\]]+)\]\(([^)]+)\)$/;

type Block =
  | { kind: 'text'; text: string }
  | { kind: 'button'; label: string; url: string }
  | { kind: 'space' };

/**
 * Reads the template (not the filled-in text), so a value such as a customer's name can never
 * become a button or a link by itself.
 */
function blocks(template: string, values: TemplateValues): Block[] {
  return template.split(/\r?\n/).map((line): Block => {
    const trimmed = line.trim();
    if (!trimmed) return { kind: 'space' };
    const button = BUTTON.exec(trimmed);
    if (button) {
      const url = safeUrl(render(button[2] ?? '', values));
      if (url) return { kind: 'button', label: render(button[1] ?? '', values), url };
      // A button whose address is missing is left out rather than shown as broken text.
      return { kind: 'space' };
    }
    return { kind: 'text', text: render(line, values) };
  });
}

/** The plain-text version: buttons become "Label: address". */
export function bodyToText(template: string, values: TemplateValues): string {
  return blocks(template, values)
    .map((b) => (b.kind === 'button' ? `${b.label}: ${b.url}` : b.kind === 'text' ? b.text : ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function bodyToHtml(template: string, values: TemplateValues, accent: string): string {
  return blocks(template, values)
    .map((b) => {
      if (b.kind === 'space') return '';
      if (b.kind === 'text')
        return `<p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:#1f1e1c">${escape(b.text)}</p>`;
      return `<p style="margin:22px 0"><a href="${escape(b.url)}" style="display:inline-block;background:${accent};color:#ffffff;text-decoration:none;padding:13px 28px;font-size:15px;letter-spacing:.02em">${escape(b.label)}</a></p>`;
    })
    .join('');
}

export interface Layout {
  subject: string;
  bodyTemplate: string;
  values: TemplateValues;
  branding: Branding;
  /** Marketing emails carry a way out in the footer. */
  unsubscribeUrl?: string | null;
  unsubscribeLabel?: string;
}

/** One table-based, inline-styled page: it works in every mail app, left-to-right and right-to-left. */
export function renderEmailHtml(layout: Layout): string {
  const { branding: b } = layout;
  const accent = /^#[0-9A-Fa-f]{6}$/.test(b.accent) ? b.accent : DEFAULT_ACCENT;
  const dir = b.rtl ? 'rtl' : 'ltr';
  const align = b.rtl ? 'right' : 'left';
  const logo =
    b.logoUrl && safeUrl(b.logoUrl)
      ? `<img src="${escape(safeUrl(b.logoUrl) ?? '')}" alt="${escape(b.brandName)}" height="56" style="display:block;margin:0 auto;height:56px;border:0">`
      : `<span style="font-size:22px;letter-spacing:.14em;text-transform:uppercase;color:${accent}">${escape(b.brandName)}</span>`;
  const unsub =
    layout.unsubscribeUrl && safeUrl(layout.unsubscribeUrl)
      ? `<p style="margin:12px 0 0"><a href="${escape(safeUrl(layout.unsubscribeUrl) ?? '')}" style="color:#6b665f">${escape(layout.unsubscribeLabel ?? 'Unsubscribe')}</a></p>`
      : '';
  return `<!doctype html><html lang="${b.rtl ? 'ar' : 'en'}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(layout.subject)}</title></head><body style="margin:0;padding:0;background:#f8f5f1"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8f5f1"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px"><tr><td align="center" style="padding:8px 0 22px">${logo}</td></tr><tr><td dir="${dir}" style="background:#ffffff;border:1px solid #ece6de;padding:32px 36px;text-align:${align};font-family:Helvetica,Arial,sans-serif">${bodyToHtml(layout.bodyTemplate, layout.values, accent)}</td></tr><tr><td align="center" style="padding:20px 12px;font-family:Helvetica,Arial,sans-serif;font-size:13px;line-height:1.5;color:#6b665f">${b.footer ? `<p style="margin:0">${escape(b.footer).replace(/\r?\n/g, '<br>')}</p>` : ''}${unsub}</td></tr></table></td></tr></table></body></html>`;
}
