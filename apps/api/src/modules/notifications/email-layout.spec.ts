import { bodyToText, renderEmailHtml } from './email-layout';

const branding = {
  brandName: 'Matilda <Flower>',
  logoUrl: null,
  accent: '#154D3F',
  footer: null,
  rtl: false,
};

describe('email layout', () => {
  it('turns a [Label](url) line into a button and a plain line in the text version', () => {
    const body = 'Hello {{customerName}},\n[Confirm]({{link}})';
    const values = { customerName: 'Sara', link: 'https://flower.example/verify?token=abc' };
    expect(bodyToText(body, values)).toBe(
      'Hello Sara,\nConfirm: https://flower.example/verify?token=abc',
    );
    const html = renderEmailHtml({ subject: 'Hi', bodyTemplate: body, values, branding });
    expect(html).toContain('href="https://flower.example/verify?token=abc"');
  });

  it('escapes values and refuses links that are not http(s)', () => {
    const html = renderEmailHtml({
      subject: 'x',
      bodyTemplate: 'Hi {{customerName}}\n[Go]({{link}})',
      values: { customerName: '<script>alert(1)</script>', link: 'javascript:alert(1)' },
      branding,
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('javascript:');
  });

  it('does not let a value inject a link into the wording', () => {
    const html = renderEmailHtml({
      subject: 'x',
      bodyTemplate: 'Hi {{customerName}}',
      values: { customerName: '[Click](https://evil.example)' },
      branding,
    });
    expect(html).not.toContain('href="https://evil.example"');
  });

  it('lays out right-to-left and adds the unsubscribe link when asked', () => {
    const html = renderEmailHtml({
      subject: 'x',
      bodyTemplate: 'مرحبا',
      values: {},
      branding: { ...branding, rtl: true },
      unsubscribeUrl: 'https://flower.example/unsubscribe?token=t',
      unsubscribeLabel: 'إلغاء الاشتراك',
    });
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('unsubscribe?token=t');
  });
});
