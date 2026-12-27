// node --import tsx --test --test-concurrency=1 apps/app/test/pages/phase3/ask-offline.mjs
// 样例自检，无需启动浏览器或本机端口。
import assert from "node:assert/strict";
import { test } from "node:test";
import { origin } from "./backend.mjs";
import {
  example,
  addSecond,
  noAdmission,
  teamOpening,
  homePath,
  findPath,
  responseFor,
} from "./ask-fixtures.mjs";

test("未发布和草稿沿用首页的实际权限，画像不能绕开，活动问答可用", async () => {
  for (const [index, label] of [
    [0, "empty"],
    [1, "draft"],
  ]) {
    const state = await example(index);
    const { json: home } = responseFor(state, new URL(homePath(state.id), origin), "GET");
    assert.equal(home.profile.state, label);
    assert.equal(home.assistants.people, false);
    assert.equal(home.assistants.people_enabled, true);
    assert.equal(home.assistants.activity, true);
    assert.equal(home.recommend.state, "locked");
    if (index === 0) {
      const route = "/api/me/profile/first-step?event_id=" + state.id;
      const { json } = responseFor(state, new URL(route, origin), "GET");
      assert.equal(json.material_ids, null);
      assert.equal(json.next, "materials");
      assert.deepEqual(json.materials, []);
    }
  }
});

test("多场分别使用同一账号的对应主页，待审批者读不到目标场", async () => {
  const state = await example(2);
  teamOpening(state);
  const second = await addSecond(state);
  assert.notEqual(state.home.poster.title, second.poster.title);
  const selected = new URL(findPath(second.event_id, "activity"), origin);
  assert.equal(selected.searchParams.get("event"), second.event_id);
  assert.equal(selected.searchParams.get("mode"), "activity");
  noAdmission(state);
  assert.deepEqual(
    state.data["/api/events"].joined.map((row) => row.state),
    ["pending", "active"],
  );
  const get = (id) => responseFor(state, new URL(homePath(id), origin), "GET").json;
  assert.throws(() => get(state.id));
  assert.equal(get(second.event_id).event_id, second.event_id);
});

test("活动后只有独立回顾入口，不生成对话内容和人物卡", async () => {
  const state = await example(4);
  assert(state.home.ended);
  assert.equal(state.home.recommend.state, "history");
  assert(!state.home.assistants.people && !state.home.assistants.activity);
  state.access = "/api/conversations/old/access";
  const response = responseFor(state, new URL(state.access, origin), "GET");
  assert.equal(response.status, 403);
  assert.equal(response.json.error.code, "forbidden");
});

test("只允许明确登记的本机只读样例，提交和回放请求均被拒绝", async () => {
  const state = await example(2);
  for (const path of [
    "/api/conversations/old/stream",
    "/api/conversations/old/turns",
    "/api/contacts/requests",
    "/api/match/people/sample",
  ]) {
    assert.throws(() => responseFor(state, new URL(path, origin), "GET"));
    assert.throws(() => responseFor(state, new URL(path, origin), "POST"));
  }
  assert.throws(() => responseFor(state, new URL("/api/events", origin), "POST"));
  assert.throws(() => responseFor(state, new URL("https://invalid.example/api/events"), "GET"));
});
