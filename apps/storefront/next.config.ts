import { resolve } from 'node:path';
import type { NextConfig } from 'next';

/** Server-side address of the API (never exposed to the browser). */
const API_ORIGIN = (process.env.API_INTERNAL_URL?.trim() || 'http://localhost:4000').replace(
  /\/+$/,
  '',
);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The end-to-end run uses its own build folder so it can run beside `pnpm dev`.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Container images (Dockerfile) set NEXT_OUTPUT=standalone: a server with only the files it needs.
  ...(process.env.NEXT_OUTPUT === 'standalone' && {
    output: 'standalone' as const,
    outputFileTracingRoot: resolve(process.cwd(), '../..'),
  }),
  // Brands are told apart by hostname, so development uses names such as flower.localhost.
  allowedDevOrigins: ['*.localhost'],
  // Pictures are served from the shop's own origin.
  async rewrites() {
    return [{ source: '/api/v1/media/:path*', destination: `${API_ORIGIN}/api/v1/media/:path*` }];
  },
  // The old /products/<name> address (and the older WordPress one at /product/) lives at /product/<name>.
  async redirects() {
    return [
      { source: '/pages/:slug', destination: '/:slug', permanent: true },
      { source: '/:lang(en|ar)/pages/:slug', destination: '/:lang/:slug', permanent: true },
      { source: '/products/:slug', destination: '/product/:slug', permanent: true },
      {
        source: '/:lang(en|ar)/products/:slug',
        destination: '/:lang/product/:slug',
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          // No framing, no plug-ins, no <base> rewriting, forms only to this shop. The card
          // payment page (step 8.8) will need adding to form-action.
          {
            key: 'Content-Security-Policy',
            value: "base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",
          },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          // Browsers only honour this over https; the live site is served over https only.
          ...(process.env.NODE_ENV === 'production'
            ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000' }]
            : []),
        ],
      },
    ];
  },
};

export default nextConfig;
