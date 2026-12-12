import type { NextConfig } from "next";

const securityHeaders = [
  {
    key: 'X-Frame-Options',
    value: 'DENY',
  },
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'X-XSS-Protection',
    value: '1; mode=block',
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=31536000; includeSubDomains',
  },
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://js.stripe.com https://checkout.stripe.com",
      "worker-src 'self' blob:",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https: https://*.stripe.com https://dl.airtable.com https://v5.airtableusercontent.com https://*.supabase.co",
      "font-src 'self' data:",
      "connect-src 'self' https://api.stripe.com https://checkout.stripe.com https://api.airtable.com https://*.supabase.co",
      "frame-src 'self' https://js.stripe.com https://checkout.stripe.com https://hooks.stripe.com",
      "form-action 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "upgrade-insecure-requests",
    ].join('; '),
  },
];

/**
 * THE PITCH HOST (glaze/proposal.md, "The host split").
 *
 * beanumber.org is live and has been for a long time, so this is the
 * retroactive case: the proposal at glazedweb.com's subdomain describes the
 * site that already exists, and its "see the site" button points at
 * www.beanumber.org itself rather than at a /demo copy. Any glazedweb.com
 * subdomain or vercel.app preview is a pitch host (the same pattern anchor
 * uses; a glazedweb.com subdomain is never the client's own domain, so
 * nothing this matches should serve the real homepage). The rewrite MUST be
 * in `beforeFiles`, because app/page.tsx already answers "/" and an
 * afterFiles rewrite would never fire.
 *
 * Every path on a pitch host is noindex, so a copy of the site on our
 * address never competes with beanumber.org for its own name.
 */
const PITCH_HOSTS = '([a-z0-9-]+\\.glazedweb\\.com|[a-z0-9-]+\\.vercel\\.app)';
const onPitchHost = [{ type: 'host' as const, value: PITCH_HOSTS }];

const nextConfig: NextConfig = {
  // Native modules behind the Printful print-file routes (/print/*).
  // Bundling them breaks their binary loading; keep them external.
  serverExternalPackages: ['@resvg/resvg-js', 'sharp'],
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/', destination: '/pitch/beanumber/index.html', has: onPitchHost },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      {
        source: '/:path*',
        has: onPitchHost,
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
    ];
  },
  // URL redirects. Permanent (301) so search engines + browsers
  // cache the new canonical URL.
  async redirects() {
    return [
      {
        // Canonical host. The Vercel-level apex→www redirect was
        // issuing 307 (temporary), which tells search engines to
        // keep both hosts in the index and splits whatever link
        // equity beanumber.org accrues. This app-level rule answers
        // 308 (permanent) so the engines consolidate onto www.
        // Matched by host header so it only fires for the apex.
        source: '/:path*',
        has: [{ type: 'host', value: 'beanumber.org' }],
        destination: 'https://www.beanumber.org/:path*',
        permanent: true,
      },
      {
        // /sponsorship → /shirts. The page went through a
        // kid-picker → explore → sign-in-gated arc. Pointing the
        // legacy URL straight at /shirts keeps cold visitors on
        // the brand mechanic instead of bouncing them through a
        // gated page that will redirect them to /shirts anyway.
        source: '/sponsorship',
        destination: '/shirts',
        permanent: true,
      },
    ];
  },
  // next/image optimization. We use this for every kid hero photo,
  // OtherKidsAtCampus strip image, CampusNewsfeed cover, etc. The
  // optimizer fetches the source, transcodes to WebP/AVIF sized for
  // the device, and edge-caches.
  //
  // Allowed source hosts:
  //   - Supabase Storage (current home for migrated kid + newsletter
  //     photos; permanent URLs, no expiry).
  //   - Airtable CDN hosts (legacy era — kept allowlisted so any
  //     in-flight Airtable-sourced URLs still optimize correctly
  //     during the cutover window. Can be removed once Airtable
  //     reads are fully retired.).
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '*.supabase.co' },
      // The site's own files, linked by full address. A newsletter
      // cover set to https://www.beanumber.org/... was refused (400)
      // on /news and every kid page until these were allowed.
      { protocol: 'https', hostname: 'www.beanumber.org' },
      { protocol: 'https', hostname: 'beanumber.org' },
      { protocol: 'https', hostname: 'v5.airtableusercontent.com' },
      { protocol: 'https', hostname: 'dl.airtable.com' },
    ],
    // Modern formats first; Next.js will fall back to the original
    // if the browser doesn't accept these.
    formats: ['image/avif', 'image/webp'],
    // Hold optimized variants for a year instead of the 60-second
    // default. Without this the optimizer re-fetches the ORIGINAL
    // from Supabase Storage every minute per (image, width, format)
    // combination — 55 roster photos at ~550KB across several device
    // widths and two formats is thousands of full-size origin pulls a
    // day for traffic that should cost one pull per photo. That
    // amplification is what exhausted the 5GB cached-egress quota on
    // 2026-08-07 and returned 402 for every photo on the site, the
    // app, and the admin panel.
    //
    // Safe because every storage path is immutable by construction:
    // uploadAttachment writes `<kind>/<scope>/<timestamp>-<file>`, so
    // replacing a kid's photo produces a NEW URL rather than new bytes
    // at an old one. Nothing can go stale at a path we reuse.
    minimumCacheTTL: 31536000,
  },
  poweredByHeader: false,
};

export default nextConfig;
