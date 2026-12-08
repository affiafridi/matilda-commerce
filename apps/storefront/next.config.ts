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
  // Brands are told apart by hostname, so development uses names such as flower.localhost.
  allowedDevOrigins: ['*.localhost'],
  // Pictures are served from the shop's own origin.
  async rewrites() {
    return [{ source: '/api/v1/media/:path*', destination: `${API_ORIGIN}/api/v1/media/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
