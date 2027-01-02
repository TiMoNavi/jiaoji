// 正式构建的 Next 路由器在进程内接收请求。不监听端口，也不访问真实会话或资料。
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Socket } from "node:net";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { once } from "node:events";

const zones = ["app", "site", "devtools"];
const paths = [
  "/dev",
  "/dev/people",
  "/dev/profile",
  "/dev/profile/river/public/manual",
  "/dev/profile/blocks",
  "/dev/profile/lab",
  "/dev/profile/media/river",
  "/dev/ui",
  "/mock-media/river/photo.jpg",
  "/preview-assets/_next/static/chunks/example.js",
];
const users = {
  visitor: {},
  member: { cookie: "jiaoji_session=test-member" },
  admin: { cookie: "jiaoji_session=test-admin" },
};

async function check(handle, mocks, path, user, rsc, expected = 404) {
  const chunks = [];
  const headers = { host: "localhost", ...users[user], ...(rsc ? { rsc: "1" } : {}) };
  const { req, res } = mocks({
    url: path,
    socket: new Socket(),
    headers,
    method: "GET",
    resWriter(chunk) {
      chunks.push(Buffer.from(chunk));
      return true;
    },
  });
  try {
    await handle(req, res);
  } finally {
    req.socket.destroy();
  }
  assert.equal(res.statusCode, expected, [path, user, rsc ? "RSC" : "HTML"].join(" "));
  const body = Buffer.concat(chunks).toString("utf8");
  assert.ok(body.length && res.finished, "没有收到完整响应 " + path);
  assert.ok(!/对话预览（虚构数据）|@jiaoji\/mocks|河岸创作夜/.test(body));
}

async function runZone(zone) {
  const directory = new URL(`../../../${zone}/`, import.meta.url);
  const require = createRequire(new URL("package.json", directory));
  const next = require("next");
  const { createRequestResponseMocks } = require("next/dist/server/lib/mock-request");
  const app = next({ dev: false, dir: fileURLToPath(directory) });
  try {
    await app.prepare();
    const handle = app.getRequestHandler();
    const known = { app: "/login", site: "/terms" }[zone];
    if (known) await check(handle, createRequestResponseMocks, known, "visitor", false, 200);
    let count = 0;
    for (const path of paths)
      for (const user of Object.keys(users))
        for (const rsc of [false, true]) {
          await check(handle, createRequestResponseMocks, path, user, rsc);
          count++;
        }
    return count;
  } finally {
    await app.close();
  }
}

if (zones.includes(process.argv[2])) {
  try {
    const count = await runZone(process.argv[2]);
    process.send?.(count);
    console.info("ok", process.argv[2], count, "responses with status 404");
  } catch (error) {
    process.exitCode = 1;
    console.error(error);
  }
} else {
  await import("./routes.mjs");
  for (const zone of zones) {
    test(`正式构建 ${zone} 关闭开发预览`, { timeout: 60000 }, async () => {
      const child = fork(fileURLToPath(import.meta.url), [zone], {
        env: { ...process.env, NODE_ENV: "production", JIAOJI_ENABLE_PREVIEW: "1" },
        timeout: 55000,
      });
      let completed = 0;
      child.once("message", (count) => {
        completed = count;
      });
      const [code] = await once(child, "close");
      assert.equal(code, 0);
      assert.equal(completed, paths.length * Object.keys(users).length * 2);
    });
  }
}
