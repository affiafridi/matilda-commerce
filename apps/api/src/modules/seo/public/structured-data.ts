import type { Organization } from '@matilda/validation';

/**
 * Structured data (docs/SEO.md) as plain JSON-LD objects. Only facts the platform really holds are
 * stated: ratings only from approved shopper reviews, no stock claims. The storefront must escape `<` when embedding them.
 */

const CONTEXT = 'https://schema.org';
export type JsonLd = Record<string, unknown>;

const compact = (value: JsonLd): JsonLd =>
  Object.fromEntries(
    Object.entries(value).filter(
      ([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0),
    ),
  );

export const breadcrumb = (trail: readonly { name: string; url: string }[]): JsonLd => ({
  '@context': CONTEXT,
  '@type': 'BreadcrumbList',
  itemListElement: trail.map((item, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name: item.name,
    item: item.url,
  })),
});

export function organizationData(
  organization: Organization,
  brandName: string,
  url: string,
  logo: string | null,
): JsonLd {
  const { phone, email } = organization;
  return compact({
    '@context': CONTEXT,
    '@type': 'Organization',
    name: organization.name ?? brandName,
    url,
    logo,
    sameAs: organization.sameAs,
    contactPoint:
      phone || email
        ? compact({
            '@type': 'ContactPoint',
            contactType: 'customer service',
            telephone: phone,
            email,
          })
        : null,
  });
}

export interface BranchFacts {
  name: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  area: string | null;
  countryIso2: string;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
}

export function localBusiness(branch: BranchFacts, url: string): JsonLd {
  const street = [branch.addressLine1, branch.addressLine2].filter(Boolean).join(', ');
  return compact({
    '@context': CONTEXT,
    '@type': 'LocalBusiness',
    name: branch.name,
    url,
    telephone: branch.phone,
    address: compact({
      '@type': 'PostalAddress',
      streetAddress: street || null,
      addressLocality: branch.area ?? branch.city,
      addressRegion: branch.area ? branch.city : null,
      addressCountry: branch.countryIso2,
    }),
    geo:
      branch.latitude !== null && branch.longitude !== null
        ? { '@type': 'GeoCoordinates', latitude: branch.latitude, longitude: branch.longitude }
        : null,
  });
}

export interface ProductFacts {
  id: string;
  name: string;
  description: string | null;
  url: string;
  brandName: string;
  images: string[];
  price: { currency: string; display: string };
  /** One entry per variation sold in the market; empty for a product without variations. */
  variants: {
    name: string;
    images: string[];
    price: { currency: string; display: string };
  }[];
  variesBy: string[];
  /** Approved shopper reviews, when the shop shows reviews and there are some. */
  rating?: { average: number; count: number } | null;
}

const offer = (url: string, price: { currency: string; display: string }) => ({
  '@type': 'Offer',
  url,
  priceCurrency: price.currency,
  price: price.display,
});

export function productData(p: ProductFacts): JsonLd {
  const shared = {
    '@context': CONTEXT,
    name: p.name,
    description: p.description,
    url: p.url,
    image: p.images,
    brand: { '@type': 'Brand', name: p.brandName },
    aggregateRating: p.rating
      ? {
          '@type': 'AggregateRating',
          ratingValue: p.rating.average,
          reviewCount: p.rating.count,
          bestRating: 5,
          worstRating: 1,
        }
      : null,
  };
  if (p.variants.length === 0) {
    return compact({ ...shared, '@type': 'Product', offers: offer(p.url, p.price) });
  }
  return compact({
    ...shared,
    '@type': 'ProductGroup',
    productGroupID: p.id,
    variesBy: p.variesBy,
    hasVariant: p.variants.map((v) =>
      compact({
        '@type': 'Product',
        name: v.name,
        image: v.images,
        offers: offer(p.url, v.price),
      }),
    ),
  });
}

export function blogPosting(post: {
  headline: string;
  description: string | null;
  url: string;
  publishedAt: string | null;
  author: string | null;
  publisher: string;
  image: string | null;
}): JsonLd {
  return compact({
    '@context': CONTEXT,
    '@type': 'BlogPosting',
    headline: post.headline,
    description: post.description,
    mainEntityOfPage: post.url,
    datePublished: post.publishedAt,
    image: post.image,
    author: post.author
      ? { '@type': 'Person', name: post.author }
      : { '@type': 'Organization', name: post.publisher },
    publisher: { '@type': 'Organization', name: post.publisher },
  });
}

/** The questions a page answers in its visible question-and-answer sections. */
export function faqPage(items: readonly { question: string; answer: string }[]): JsonLd {
  return {
    '@context': CONTEXT,
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  };
}
