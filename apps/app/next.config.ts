import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const transpilePackages = [
  "@jiaoji/api-client",
  "@jiaoji/feature-activities",
  "@jiaoji/feature-contacts",
  "@jiaoji/feature-discovery",
  "@jiaoji/feature-event",
  "@jiaoji/feature-inbox",
  "@jiaoji/feature-profile",
  "@jiaoji/schema",
  "@jiaoji/web-kit",
];

export default function config(phase: string): NextConfig {
  const previews =
    phase === PHASE_DEVELOPMENT_SERVER &&
    process.env.NODE_ENV !== "production" &&
    process.env.JIAOJI_ENABLE_PREVIEW === "1";
  return {
    distDir: process.env.NEXT_DIST_DIR ?? ".next",
    cacheComponents: true,
    devIndicators: false,
    partialPrefetching: true,
    async rewrites() {
      const api = process.env.API_ORIGIN ?? "http://127.0.0.1:4200";
      // SITE_ORIGIN 是对外分享地址，与公开站进程监听的内部地址分开。
      const site =
        process.env.SITE_SERVICE_ORIGIN ?? "http://127.0.0.1:" + (process.env.SITE_PORT ?? "3101");
      const preview =
        process.env.PREVIEW_SERVICE_ORIGIN ??
        "http://127.0.0.1:" + (process.env.DEVTOOLS_PORT ?? "3102");
      const sitePaths = ["/", "/privacy", "/terms", "/e/:code", "/p/:id", "/site-assets/:path*"];
      const previewPaths = previews
        ? ["/dev/:path*", "/mock-media/:path*", "/preview-assets/:path*"]
        : [];
      return [
        { source: "/api/:path*", destination: api + "/api/:path*" },
        ...sitePaths.map((source) => ({ source, destination: site + source })),
        ...previewPaths.map((source) => ({ source, destination: preview + source })),
      ];
    },
    turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } },
    transpilePackages,
  };
}
