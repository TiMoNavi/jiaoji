import type { NextConfig } from "next";

// 与 references/homepage/next.config.ts 保持一致。
// Next.js 16 的破坏性变更见 node_modules/next/dist/docs/app/guides/upgrading/version-16.md
//（Turbopack 默认开启、next lint 移除、middleware 改名 proxy、params 等请求 API 异步化）。
const nextConfig: NextConfig = {
  // 支持隔离构建，避免构建期间改写正在服务的版本。
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  cacheComponents: true,
  devIndicators: false,
  partialPrefetching: true,
  // 页面和接口同一个来源，登录 Cookie 才能用。生产环境由反向代理做同样的转发。
  async rewrites() {
    const api = process.env.API_ORIGIN ?? "http://127.0.0.1:4200";
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  transpilePackages: [
    "@jiaoji/api-client",
    "@jiaoji/schema",
    "@jiaoji/ui",
    "@jiaoji/motion",
    "@jiaoji/blocks",
    "@jiaoji/mocks",
  ],
};

export default nextConfig;
