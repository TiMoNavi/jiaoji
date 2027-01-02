import { afterEach, expect, it, vi } from "vitest";
import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
} from "next/constants";
import application from "../next.config";
import previews from "../../devtools/next.config";

afterEach(() => vi.unstubAllEnvs());

const cases = [
  ["开发默认", PHASE_DEVELOPMENT_SERVER, "development", undefined, false],
  ["开发显式关闭", PHASE_DEVELOPMENT_SERVER, "development", "0", false],
  ["开发显式打开", PHASE_DEVELOPMENT_SERVER, "development", "1", true],
  ["正式环境误用开发命令", PHASE_DEVELOPMENT_SERVER, "production", "1", false],
  ["正式构建误开开关", PHASE_PRODUCTION_BUILD, "production", "1", false],
  ["正式启动误开开关", PHASE_PRODUCTION_SERVER, "production", "1", false],
  ["正式构建误设环境", PHASE_PRODUCTION_BUILD, "development", "1", false],
] as const;

it.each(cases)("%s，应用入口与预览站开关一致", async (_, phase, environment, flag, open) => {
  vi.stubEnv("NODE_ENV", environment);
  vi.stubEnv("JIAOJI_ENABLE_PREVIEW", flag);
  const routes = await application(phase).rewrites?.();
  if (!Array.isArray(routes)) throw new Error("缺少转发规则");
  const paths = routes.map(({ source }) => source);
  for (const path of ["/dev/:path*", "/mock-media/:path*", "/preview-assets/:path*"]) {
    expect(paths.includes(path)).toBe(open);
  }
  for (const path of ["/", "/e/:code", "/p/:id", "/api/:path*"]) expect(paths).toContain(path);
  const config = previews(phase);
  expect(config.pageExtensions?.includes("tsx")).toBe(open);
  expect(config.pageExtensions?.includes("ts")).toBe(open);
  expect(config.transpilePackages?.includes("@jiaoji/mocks")).toBe(open);
  expect(Boolean(config.assetPrefix)).toBe(open);
  expect(await config.rewrites?.()).toHaveLength(open ? 1 : 0);
});
