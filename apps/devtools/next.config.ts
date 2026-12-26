import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

export default function config(phase: string): NextConfig {
  const previews =
    phase === PHASE_DEVELOPMENT_SERVER &&
    process.env.NODE_ENV !== "production" &&
    process.env.JIAOJI_ENABLE_PREVIEW === "1";
  return {
    distDir: process.env.NEXT_DIST_DIR ?? ".next",
    // 单独构建预览应用或把它误放进正式环境时，也没有页面和媒体入口。
    pageExtensions: previews ? ["tsx", "ts", "jsx", "js"] : ["disabled.tsx", "disabled.ts"],
    assetPrefix: previews ? "/preview-assets" : "",
    cacheComponents: true,
    devIndicators: false,
    partialPrefetching: true,
    async rewrites() {
      if (!previews) return [];
      const api = process.env.API_ORIGIN ?? "http://127.0.0.1:4200";

      return [{ source: "/api/:path*", destination: api + "/api/:path*" }];
    },
    turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } },
    transpilePackages: previews
      ? [
          "@jiaoji/api-client",
          "@jiaoji/blocks",
          "@jiaoji/feature-discovery",
          "@jiaoji/motion",
          "@jiaoji/policy",
          "@jiaoji/schema",
          "@jiaoji/ui",
          "@jiaoji/mocks",
        ]
      : [],
  };
}
