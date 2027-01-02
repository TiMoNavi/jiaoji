import type { NextConfig } from "next";

const config: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  assetPrefix: "/site-assets",
  cacheComponents: true,
  devIndicators: false,
  partialPrefetching: true,
  async rewrites() {
    const api = process.env.API_ORIGIN ?? "http://127.0.0.1:4200";

    return [{ source: "/api/:path*", destination: api + "/api/:path*" }];
  },
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } },
  transpilePackages: [
    "@jiaoji/api-client",
    "@jiaoji/feature-activities",
    "@jiaoji/feature-event",
    "@jiaoji/feature-profile",
    "@jiaoji/schema",
    "@jiaoji/web-kit",
  ],
};
export default config;
