/** Small helpers for the XML documents we publish (sitemaps and the product feed). */

// Characters XML 1.0 does not allow at all, even escaped.
const FORBIDDEN = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu;

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

export const xmlText = (value: string): string =>
  value.replace(FORBIDDEN, '').replace(/[&<>"']/g, (c) => ENTITIES[c]!);

export const element = (name: string, value: string): string =>
  `<${name}>${xmlText(value)}</${name}>`;

export const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>\n';
