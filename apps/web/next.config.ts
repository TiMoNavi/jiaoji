import type { NextConfig } from "next";

// 与 references/homepage/next.config.ts 保持一致。
// Next.js 16 的破坏性变更见 node_modules/next/dist/docs/app/guides/upgrading/version-16.md
//（Turbopack 默认开启、next lint 移除、middleware 改名 proxy、params 等请求 API 异步化）。
const nextConfig: NextConfig = {
  cacheComponents: true,
  devIndicators: false,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  transpilePackages: [
    "@jiaoji/schema",
    "@jiaoji/ui",
    "@jiaoji/motion",
    "@jiaoji/blocks",
    "@jiaoji/mocks",
  ],
};

export default nextConfig;
