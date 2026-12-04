import sanitizeHtml from 'sanitize-html';
import type { ApiFieldError } from '@matilda/types';

/**
 * Rich text (D7-05). The editor's structured document is stored; HTML is only ever produced here.
 * Two independent layers keep script out: a document may contain only the listed nodes, marks and
 * link forms (checked when saved), and the rendered HTML passes an allow-list sanitizer.
 */

const MAX_DEPTH = 10;
const MAX_NODES = 5000;
const MAX_TEXT = 100_000;

type Node = Record<string, unknown>;
type Content = 'blocks' | 'inline' | 'items' | 'itemBlocks' | 'none';

const BLOCKS: Record<string, Content> = {
  paragraph: 'inline',
  heading: 'inline',
  blockquote: 'blocks',
  bulletList: 'items',
  orderedList: 'items',
  horizontalRule: 'none',
};
const ITEM_BLOCKS = new Set(['paragraph', 'bulletList', 'orderedList']);
const SIMPLE_MARKS: Record<string, string> = {
  bold: 'strong',
  italic: 'em',
  underline: 'u',
  strike: 's',
};

/** A link may lead to a path on the site, an https address, an email address or a phone number. */
const SAFE_HREF =
  /^(?:\/(?!\/)[^\s\\]*|https:\/\/[^\s\\]+|mailto:[^\s\\@]+@[^\s\\@]+|tel:\+?[0-9 ()-]{3,30})$/i;

const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && !Array.isArray(v);
const attrsOf = (node: Node): Node => (isNode(node.attrs) ? node.attrs : {});
const childrenOf = (node: Node): unknown[] => (Array.isArray(node.content) ? node.content : []);

/** Everything wrong with a document, with the path of each problem; empty when it may be stored. */
export function richTextErrors(doc: unknown, path = 'body'): ApiFieldError[] {
  const errors: ApiFieldError[] = [];
  let nodes = 0;
  let text = 0;
  const bad = (at: string, message: string) => {
    if (errors.length < 20) errors.push({ path: at, message });
  };

  const walk = (value: unknown, at: string, expect: Content, depth: number): void => {
    if (errors.length >= 20) return;
    if (++nodes > MAX_NODES) return bad(path, 'The text has too many parts.');
    if (depth > MAX_DEPTH) return bad(at, 'The text is nested too deeply.');
    if (!isNode(value) || typeof value.type !== 'string') return bad(at, 'Unreadable content.');
    const type = value.type;
    const extra = Object.keys(value).filter(
      (k) => !['type', 'attrs', 'content', 'text', 'marks'].includes(k),
    );
    if (extra.length > 0) return bad(at, `Unknown field "${extra[0]}".`);

    if (expect === 'inline') {
      if (type === 'hardBreak') return;
      if (type !== 'text' || typeof value.text !== 'string') {
        return bad(at, `"${type}" is not allowed inside a line of text.`);
      }
      text += value.text.length;
      if (text > MAX_TEXT) return bad(path, 'The text is too long.');
      for (const [i, mark] of (Array.isArray(value.marks) ? value.marks : []).entries()) {
        if (!isNode(mark) || typeof mark.type !== 'string') {
          bad(`${at}.marks.${i}`, 'Unreadable formatting.');
        } else if (mark.type === 'link') {
          const href = attrsOf(mark).href;
          if (typeof href !== 'string' || href.length > 500 || !SAFE_HREF.test(href)) {
            bad(
              `${at}.marks.${i}`,
              'A link starts with /, https://, mailto: or tel: and has no spaces.',
            );
          }
        } else if (!(mark.type in SIMPLE_MARKS)) {
          bad(`${at}.marks.${i}`, `The "${mark.type}" formatting is not allowed.`);
        }
      }
      return;
    }

    if (expect === 'items') {
      if (type !== 'listItem') return bad(at, 'A list holds list items only.');
      childrenOf(value).forEach((child, i) =>
        walk(child, `${at}.content.${i}`, 'itemBlocks', depth + 1),
      );
      return;
    }

    if (expect === 'itemBlocks' && !ITEM_BLOCKS.has(type)) {
      return bad(at, `"${type}" is not allowed inside a list item.`);
    }
    const inside = Object.hasOwn(BLOCKS, type) ? BLOCKS[type] : undefined;
    if (!inside) return bad(at, `"${type}" is not allowed.`);
    if (type === 'heading' && ![2, 3, 4].includes(attrsOf(value).level as number)) {
      return bad(at, 'A heading is level 2, 3 or 4.');
    }
    if (inside !== 'none') {
      childrenOf(value).forEach((child, i) => walk(child, `${at}.content.${i}`, inside, depth + 1));
    }
  };

  if (!isNode(doc) || doc.type !== 'doc' || !Array.isArray(doc.content)) {
    return [{ path, message: 'Unreadable document.' }];
  }
  doc.content.forEach((child, i) => walk(child, `${path}.content.${i}`, 'blocks', 1));
  return errors;
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

function renderNode(value: unknown, depth: number): string {
  if (!isNode(value) || depth > MAX_DEPTH) return '';
  const inner = () =>
    childrenOf(value)
      .map((c) => renderNode(c, depth + 1))
      .join('');
  switch (value.type) {
    case 'text': {
      let html = escapeHtml(typeof value.text === 'string' ? value.text : '');
      for (const mark of Array.isArray(value.marks) ? value.marks : []) {
        if (!isNode(mark)) continue;
        const tag = SIMPLE_MARKS[String(mark.type)];
        if (tag) html = `<${tag}>${html}</${tag}>`;
        const href = attrsOf(mark).href;
        if (mark.type === 'link' && typeof href === 'string' && SAFE_HREF.test(href)) {
          const rel = /^https:/i.test(href) ? ' rel="noopener noreferrer"' : '';
          html = `<a href="${escapeHtml(href)}"${rel}>${html}</a>`;
        }
      }
      return html;
    }
    case 'hardBreak':
      return '<br />';
    case 'horizontalRule':
      return '<hr />';
    case 'paragraph':
      return `<p>${inner()}</p>`;
    case 'heading': {
      const level = [2, 3, 4].includes(attrsOf(value).level as number)
        ? (attrsOf(value).level as number)
        : 2;
      return `<h${level}>${inner()}</h${level}>`;
    }
    case 'blockquote':
      return `<blockquote>${inner()}</blockquote>`;
    case 'bulletList':
      return `<ul>${inner()}</ul>`;
    case 'orderedList': {
      const start = attrsOf(value).start;
      const from = Number.isInteger(start) && (start as number) > 1 ? ` start="${start}"` : '';
      return `<ol${from}>${inner()}</ol>`;
    }
    case 'listItem':
      return `<li>${inner()}</li>`;
    default:
      return '';
  }
}

/** The last gate for any HTML leaving the API. */
export const sanitizeRichHtml = (html: string): string =>
  sanitizeHtml(html, {
    allowedTags: [
      'p',
      'h2',
      'h3',
      'h4',
      'blockquote',
      'ul',
      'ol',
      'li',
      'br',
      'hr',
      'strong',
      'em',
      'u',
      's',
      'a',
    ],
    allowedAttributes: { a: ['href', 'rel'], ol: ['start'] },
    allowedSchemes: ['https', 'mailto', 'tel'],
    allowProtocolRelative: false,
  });

export function renderRichText(doc: unknown): string {
  if (!isNode(doc)) return '';
  return sanitizeRichHtml(
    childrenOf(doc)
      .map((c) => renderNode(c, 1))
      .join(''),
  );
}
