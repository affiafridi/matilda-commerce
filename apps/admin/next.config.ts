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
  // Same-origin proxy (decision D2-02): the browser only talks to the admin's own origin, so the
  // session cookie stays host-only and the API's Origin allow-list still sees the admin origin.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_ORIGIN}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/((?!_next/static|_next/image).*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          // No framing, no plug-ins, no <base> rewriting, forms only to the admin itself.
          {
            key: 'Content-Security-Policy',
            value: "base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",
          },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cache-Control', value: 'no-store' },
          // Browsers only honour this over https; the live admin is served over https only.
          ...(process.env.NODE_ENV === 'production'
            ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000' }]
            : []),
        ],
      },
    ];
  },
};

export default nextConfig;
