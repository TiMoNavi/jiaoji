import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

// 与拆分前 19 个产品路径和 7 个开发路径逐一对照，不执行含真实资料的样例。
const paths = {
  app: [
    "/chat",
    "/checkin",
    "/events",
    "/find",
    "/go",
    "/inbox",
    "/login",
    "/me",
    "/organizer/[id]",
    "/organizer/[id]/checkin/[activity]",
    "/organizer/new",
    "/organizer/new/form",
    "/register",
    "/start",
  ],
  site: ["/", "/e/[code]", "/p/[id]", "/privacy", "/terms"],
  devtools: [
    "/dev/people",
    "/dev/profile",
    "/dev/profile/[mock]/[view]/[template]",
    "/dev/profile/blocks",
    "/dev/profile/lab",
    "/dev/profile/media/[sample]",
    "/dev/ui",
  ],
};
for (const [zone, expected] of Object.entries(paths)) {
  const file = new URL(`../../../${zone}/.next/server/app-paths-manifest.json`, import.meta.url);
  const manifest = JSON.parse(await readFile(file, "utf8"));
  const routes = Object.keys(manifest)
    .filter((name) => !name.startsWith("/_") && name.endsWith("/page"))
    .map((name) => name.replace(/\/\([^/]+\)/g, "").replace(/\/page$/, "") || "/");
  assert.deepEqual(routes.sort(), expected, zone);
  console.info("ok", zone, routes.length);
}
