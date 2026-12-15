// @ts-check
import withSerwistInit from "@serwist/next";

// You may want to use a more robust revision to cache
// files more efficiently.
// A viable option is `git rev-parse HEAD`.
const revision = crypto.randomUUID();

const withSerwist = withSerwistInit({
  cacheOnNavigation: true,
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV === "development",
  additionalPrecacheEntries: [{ url: "/~offline", revision }],
});

/** @type {import("next").NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Static export served by Cloudflare Workers Static Assets (see wrangler.jsonc).
  output: "export",
  images: {
    // No Next.js image server on Cloudflare: load images directly.
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.langeek.co",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "langeek.co",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "api.dicebear.com",
        port: "",
        pathname: "/**",
      },
    ],
    dangerouslyAllowSVG: true,
    contentDispositionType: "attachment",
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
  },
  experimental: {
    reactCompiler: true,
  },
  // Response headers live in public/_headers (applied by Cloudflare).
};

export default withSerwist(nextConfig);
