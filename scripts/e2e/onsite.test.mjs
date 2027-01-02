// node --test --test-concurrency=1 scripts/e2e/onsite.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { offline } from "./onsite-offline.mjs";
import { draft, join, publish, member } from "./registration-client.mjs";
import { runOnsite } from "./onsite.mjs";
import { act, section } from "./onsite-client.mjs";

test("现场七项按真实路由串联，未入场读不到，额外推进时钟检查签到码自然过期", async () => {
  await offline(async (room) => {
    const event = await publish(await draft(room.host, "离线检查", "open"));
    await member(event, room.leader, null);
    await join(event, room.leader, "active");
    await member(event, room.leader, "active");
    await runOnsite(room.host, room.leader, room);
    const verified = room.steps.map((step) => step.split(" ")[0]).sort();
    assert.deepEqual(verified, ["B10", "B11", "B12", "B13", "B14", "B15", "B16"]);
  });
});

test("出现登录或请求异常时不打印虚构身份、凭据或访问路径", async () => {
  const detail = randomUUID();
  const fail = async () => {
    throw new Error(detail);
  };
  const person = { id: randomUUID(), request: fail };
  const safe = (error) => !error.message.includes(detail) && !error.message.includes(person.id);
  await assert.rejects(runOnsite(person, person, { register: fail }), safe);
  await assert.rejects(runOnsite(person, person, { register: async () => person }), safe);
});

test("状态不符时不自动重发写入，不拼接地址、凭据或响应内容", async () => {
  let requests = 0;
  const unique = randomUUID();
  const actor = {
    request: async () => {
      requests++;
      return { status: 200, data: { sensitive: unique } };
    },
  };
  const board = { path: "/api/events/" + unique, kind: "team" };
  const close = () => act(actor, board, "create", { name: unique }, 409);
  await assert.rejects(
    section("已关组队", close),
    (error) => error.message.includes("应返回 409，收到 200") && !error.message.includes(unique),
  );
  assert.equal(requests, 1);
});
