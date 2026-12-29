import { createHash } from "node:crypto";
import { method } from "@jiaoji/schema";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { allowedCallers, internalGuard, internalHandler, serviceAuth } from "../src";

const ping = method(z.object({}), z.object({ ok: z.boolean() }));
const contract = { connected: ping, incomingSource: ping };
const names = ["agent", "match", "profile", "notify"] as const;
const secrets = Object.fromEntries(names.map((name) => [name, `${name}-secret-`.padEnd(40, "x")]));
const env = {
  SERVICE_TOKEN: "contact-secret-".padEnd(40, "x"),
  INTERNAL_CALLER_HASHES: names
    .map((name) => `${name}:${createHash("sha256").update(secrets[name]!).digest("hex")}`)
    .join(","),
};
const handle = internalHandler(
  contract,
  { connected: async () => ({ ok: true }), incomingSource: async () => ({ ok: true }) },
  internalGuard("contact", "api", serviceAuth(env, "contact")),
);
const call = async (authorization: string, method = "connected") =>
  (
    await handle(
      method,
      new Request("http://x", { method: "POST", headers: { authorization }, body: "{}" }),
    )
  ).status;

describe("内部接口按服务放行", () => {
  it("只有登记过的调用方能进来", async () => {
    expect(allowedCallers("contact", "api").sort()).toEqual(["api", "match", "profile"]);
    expect(await call(`Bearer profile.${secrets.profile}`)).toBe(200);
  });

  it("推荐可请求介绍状态，具体数据仍由联系服务逐个方法限制", async () => {
    expect(await call(`Bearer match.${secrets.match}`, "incomingSource")).toBe(200);
    expect(await call(`Bearer agent.${secrets.agent}`)).toBe(401);
  });

  it("冒名和错密钥都拒绝", async () => {
    expect(await call(`Bearer profile.${secrets.match}`)).toBe(401);
    expect(await call(`Bearer ${secrets.profile}`)).toBe(401);
    expect(await call("")).toBe(401);
  });

  it("合组后工具只接受对话进程", () => {
    expect(allowedCallers("profile", "tools").sort()).toEqual(["agent"]);
  });

  it("缺配置时进程起不来", () => {
    expect(() => serviceAuth({}, "match")).toThrow("SERVICE_TOKEN");
    expect(() => serviceAuth({ SERVICE_TOKEN: env.SERVICE_TOKEN }, "match")).toThrow(
      "INTERNAL_CALLER_HASHES",
    );
  });
});

it("通知模块不再反向核对，也不能借此拿到联系方式或代办操作", async () => {
  const dispatch = internalHandler(
    { notificationTarget: ping, add: ping, list: ping },
    {
      notificationTarget: async () => ({ ok: true }),
      add: async () => ({ ok: true }),
      list: async () => ({ ok: true }),
    },
    internalGuard("contact", "api", serviceAuth(env, "contact")),
  );
  const send = (method: string) =>
    dispatch(
      method,
      new Request("http://x", {
        method: "POST",
        headers: { authorization: `Bearer notify.${secrets.notify}` },
        body: "{}",
      }),
    );
  expect((await send("notificationTarget")).status).toBe(401);
  expect((await send("list")).status).toBe(401);
  expect((await send("add")).status).toBe(401);
});
