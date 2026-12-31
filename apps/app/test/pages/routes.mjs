import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// 先查正式产物。误带入开发路径时停止，不运行那些样例。
const paths = {
  app: [
    "/chat",
    "/checkin",
    "/discover",
    "/events",
    "/find",
    "/go",
    "/inbox",
    "/login",
    "/me",
    "/organizer/[id]",
    "/organizer/[id]/checkin/[activity]",
    "/organizer/new",
    "/organizer/new/chat",
    "/organizer/new/form",
    "/register",
    "/start",
  ],
  site: ["/", "/e/[code]", "/p/[id]", "/privacy", "/terms"],
  devtools: [],
};
const previewRoute = /^\/(?:dev|mock-media|preview-assets)(?:\/|$)/;
const samples = /找人对话预览（虚构数据）|@jiaoji\/mocks|\/mock-media\/|\/dev\/profile\/lab/;

async function checkAssets(root) {
  let checked = 0;
  for (const name of await readdir(root, { recursive: true })) {
    if (!/\.(?:[cm]?js|map|html|txt|rsc|json|css|body)$/.test(name)) continue;
    const body = await readFile(join(root, name), "utf8");
    assert.ok(!samples.test(body), "开发样例进入正式产物 " + name);
    checked++;
  }
  return checked;
}

async function checkRoutes(zone, expected) {
  const dist = fileURLToPath(new URL(`../../../${zone}/.next/`, import.meta.url));
  const read = async (name) => JSON.parse(await readFile(join(dist, name), "utf8"));
  const manifest = await read("server/app-paths-manifest.json");
  const routes = Object.keys(manifest).map((name) => name.replace(/\/\([^/]+\)/g, ""));
  const pages = routes
    .filter((name) => !name.startsWith("/_") && name.endsWith("/page"))
    .map((name) => name.replace(/\/page$/, "") || "/");
  assert.deepEqual(pages.sort(), expected, zone);
  assert.ok(!routes.some((path) => previewRoute.test(path)), zone + " 存在预览路由");
  const { rewrites } = await read("routes-manifest.json");
  const rules = Object.values(rewrites).flat();
  assert.ok(!rules.some((rule) => previewRoute.test(rule.source)), zone + " 仍转发开发预览");
  if (zone === "app") {
    const has = (source) => rules.some((rule) => rule.source === source);
    assert.ok(has("/e/:code") && has("/p/:id") && has("/api/:path*"));
  }
  const assets = await checkAssets(join(dist, "static"));
  const server = await checkAssets(join(dist, "server"));
  assert.ok(assets && server, "未找到静态或服务端产物");
  console.info("ok", zone, pages.length, "pages", assets + server, "assets");
}

for (const [zone, expected] of Object.entries(paths)) await checkRoutes(zone, expected);
