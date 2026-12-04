/** @type {import('next').NextConfig} */
const isDev = process.env.NODE_ENV !== 'production';

function resolveBackendOrigin() {
  const rawUrl =
    process.env.NEXT_PUBLIC_FASTAPI_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:8000';
  try {
    return new URL(rawUrl).origin;
  } catch {
    return 'http://localhost:8000';
  }
}

const backendOrigin = resolveBackendOrigin();
const connectSources = Array.from(
  new Set([
    "'self'",
    backendOrigin,
    ...(isDev ? ['http://localhost:8000', 'http://127.0.0.1:8000', 'ws://localhost:3000', 'ws://127.0.0.1:3000'] : []),
  ])
).join(' ');

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  `connect-src ${connectSources}`,
].join('; ');

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: contentSecurityPolicy },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
