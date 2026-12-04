import { renderRichText, richTextErrors, sanitizeRichHtml } from './rich-text';

const doc = (...content: unknown[]) => ({ type: 'doc', content });
const p = (...content: unknown[]) => ({ type: 'paragraph', content });
const text = (value: string, ...marks: unknown[]) => ({ type: 'text', text: value, marks });
const link = (href: string) => ({ type: 'link', attrs: { href, target: '_blank' } });

describe('rich text', () => {
  it('renders the allowed blocks and formatting', () => {
    const body = doc(
      { type: 'heading', attrs: { level: 2 }, content: [text('Care')] },
      p(text('Keep ', { type: 'bold' }), text('cool', link('/care'))),
      {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [p(text('Water daily'))] }],
      },
    );
    expect(richTextErrors(body)).toEqual([]);
    expect(renderRichText(body)).toBe(
      '<h2>Care</h2><p><strong>Keep </strong><a href="/care">cool</a></p><ul><li><p>Water daily</p></li></ul>',
    );
  });

  it('shows markup typed as text instead of running it', () => {
    const body = doc(p(text('<script>alert(1)</script> & "quotes"')));
    expect(renderRichText(body)).toBe(
      '<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; "quotes"</p>',
    );
  });

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:text/html,<script>',
    'vbscript:x',
    '//evil.example',
    '/\\evil.example',
    'http://insecure.example',
    ' https://example.test',
    'https://example.test/" onmouseover="x y',
  ])('refuses and never renders the link %s', (href) => {
    const body = doc(p(text('here', link(href))));
    expect(richTextErrors(body)).toHaveLength(1);
    expect(renderRichText(body)).toBe('<p>here</p>');
  });

  it.each([
    [{ type: 'image', attrs: { src: 'x' } }],
    [{ type: 'html', content: [] }],
    [{ type: 'iframe' }],
    [{ type: 'constructor' }],
    [{ type: 'heading', attrs: { level: 1 }, content: [] }],
    [p({ type: 'paragraph', content: [] })],
    [{ type: 'bulletList', content: [p()] }],
    [{ type: 'paragraph', html: '<b>' }],
    [p(text('x', { type: 'textStyle', attrs: { color: 'red' } }))],
  ])('refuses the disallowed content %j', (node) => {
    expect(richTextErrors(doc(node)).length).toBeGreaterThan(0);
  });

  it('refuses unreadable, over-long and over-deep documents', () => {
    expect(richTextErrors('<p>x</p>')).toHaveLength(1);
    expect(richTextErrors(doc(p(text('x'.repeat(100_001)))))).toHaveLength(1);
    let deep: unknown = p(text('x'));
    for (let i = 0; i < 20; i += 1) deep = { type: 'blockquote', content: [deep] };
    expect(richTextErrors(doc(deep))[0]?.message).toMatch(/deeply/);
  });

  it('strips anything outside the allow list from HTML', () => {
    expect(
      sanitizeRichHtml(
        '<p onclick="x()">a<img src=x onerror=y><a href="javascript:z" style="c">b</a></p><script>q</script>',
      ),
    ).toBe('<p>a<a>b</a></p>');
  });
});
