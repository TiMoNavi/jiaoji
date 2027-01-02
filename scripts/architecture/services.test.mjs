import { test } from "node:test";
import assert from "node:assert/strict";
import { inspect } from "./inspect-services.mjs";
import { checkServices } from "./services.mjs";
import { graphStats } from "./service-graph.mjs";
const unit = (module, code) => ["services/" + module + "/src/probe.ts", code];
const invalid = (...records) => checkServices(records, undefined, {}).errors.join("\n");
test("在账号组添加反向客户端，即使改了导入名也不能通过", () => {
  const code =
    'import {internalClient as request} from "@jiaoji/service-kit";request("signup",SIGNUP_INTERNAL,options);';
  assert.match(invalid(unit("identity", code)), /反向调用 identity → event/);
});
test("服务、同进程、工具回入口、组内模块绕圈分别拒绝", () => {
  assert.match(invalid(unit("event", 'internalClient("signup",a,b)')), /同组网络调用/);
  assert.match(invalid(unit("agent", 'internalClient("api",a,b)')), /反向调用 agent → api/);
  const ring = invalid(
    unit("event", 'import "@jiaoji/signup";'),
    unit("signup", 'export * from "@jiaoji/roster/public";'),
    unit("roster", 'import("@jiaoji/event");'),
  );
  assert.match(ring, /模块相互依赖 event → signup → roster → event/);
  const edges = [
    ["a", "b"],
    ["b", "a"],
    ["b", "c"],
    ["c", "a"],
    ["other", "c"],
  ];
  assert.deepEqual(graphStats(["a", "b", "c", "other"], edges), {
    nodes: 4,
    edges: 5,
    mutual: 1,
    cyclic: 3,
  });
});
test("模块公开入口可用，表、相对越界、动态引用和跨进程引用会被拒绝", () => {
  const issues = (code) => inspect(...unit("event", code)).errors;
  assert.deepEqual(issues('import {x} from "@jiaoji/signup/compose"'), []);
  for (const code of [
    'import "@jiaoji/signup/db";',
    'export * from "@jiaoji/signup/db";',
    'require("@jiaoji/signup/db");',
    'import("@jiaoji/signup/db");',
    'import "../../signup/src/db";',
    'import "@jiaoji/match";',
    'db.execute(sql~select id from "signup"."members"~);',
    "db.execute(sql~UPDATE roster.people set flag=true~);",
  ]) {
    assert.ok(issues(code.replaceAll("~", String.fromCharCode(96))).length, code);
  }
});
test("入口的两个模块都不能连接数据库", () => {
  for (const dir of ["api", "gateway"])
    for (const src of [
      'import "postgres";',
      'import "@jiaoji/db";',
      "const x=process.env.DATABASE_URL;",
    ]) {
      assert.ok(inspect("apps/" + dir + "/src/main.ts", src).errors.length);
    }
});
