import type { NextConfig } from "next";

const config: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  assetPrefix: "/preview-assets",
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
    "@jiaoji/blocks",
    "@jiaoji/feature-discovery",
    "@jiaoji/motion",
    "@jiaoji/policy",
    "@jiaoji/schema",
    "@jiaoji/ui",
    "@jiaoji/mocks",
  ],
};
export default config;
