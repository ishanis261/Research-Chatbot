
const isDev = process.env.NODE_ENV !== 'production';

function toOrigin(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    return new URL(rawUrl.trim()).origin;
  } catch {
    return null;
  }
}

function buildContentSecurityPolicy() {
  const connectSources = new Set([
    "'self'",
    'http://localhost:8000',
    'http://127.0.0.1:8000',
  ]);

  for (const envUrl of [
    process.env.NEXT_PUBLIC_FASTAPI_URL,
    process.env.NEXT_PUBLIC_API_URL,
    process.env.NEXT_PUBLIC_SUPABASE_URL,
  ]) {
    const origin = toOrigin(envUrl);
    if (origin) connectSources.add(origin);
  }

  if (isDev) {
    connectSources.add('ws://localhost:3000');
    connectSources.add('ws://127.0.0.1:3000');
    connectSources.add('http://localhost:3000');
    connectSources.add('http://127.0.0.1:3000');
  }

  const scriptSrc = isDev
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
    : "script-src 'self' 'unsafe-inline'";

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: data: blob:",
    "font-src 'self' data:",
    `connect-src ${Array.from(connectSources).join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,

  images: {
    unoptimized: true,
    remotePatterns: [],
  },

  async headers() {
    const commonSecurityHeaders = [
      {
        key: 'Content-Security-Policy',
        value: buildContentSecurityPolicy(),
      },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      {
        key: 'Referrer-Policy',
        value: 'strict-origin-when-cross-origin',
      },
      {
        key: 'Permissions-Policy',
        value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()',
      },
    ];

    return [
      {
        source: '/:path*',
        headers: commonSecurityHeaders,
      },
      {
        source: '/(chat|upload|settings)/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-store, no-cache, must-revalidate, private',
          },
        ],
      },
    ];
  },
};

export default nextConfig;