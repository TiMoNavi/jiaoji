// node --import tsx --test --test-concurrency=1 apps/app/test/pages/phase3/ask-offline.mjs
// 样例自检，无需启动浏览器或本机端口。
import assert from "node:assert/strict";
import { test } from "node:test";
import { planetPath, RegistrationReusable } from "@jiaoji/schema";
import { me, reusablePath } from "../fixtures.mjs";
import { origin } from "./backend.mjs";
import {
  example,
  addSecond,
  allowMember,
  noAdmission,
  teamOpening,
  homePath,
  findPath,
  oldActivityPath,
  responseFor,
} from "./ask-fixtures.mjs";

test("未发布和草稿仍能问活动，不得读取星球名单", async () => {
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
    const roster = new URL("/api" + planetPath(state.id), origin);
    assert.throws(() => responseFor(state, roster, "GET"));
    if (index === 0) {
      const route = "/api/me/profile/first-step?event_id=" + state.id;
      const { json } = responseFor(state, new URL(route, origin), "GET");
      assert.equal(json.material_ids, null);
      assert.equal(json.next, "materials");
      assert.deepEqual(json.materials, []);
    }
  }
});

test("画像欢迎页只读当前登录者本场的可复用报名资料", async () => {
  const state = await example(0);
  const other = await addSecond(state);
  const request = (event, query = "", method = "GET") =>
    responseFor(state, new URL("/api" + reusablePath(event) + query, origin), method).json;
  const account = state.data["/api/account/me"];
  assert.deepEqual(RegistrationReusable.parse(request(state.id)), {
    user_id: account.id,
    current: {},
    previous: {},
  });
  assert.throws(() => request(state.id, "", "POST"));
  assert.throws(() => request(state.id, "?event_id=" + other.event_id));
  assert.throws(() => request(other.event_id));
  state.selected = other.event_id;
  assert.throws(() => request(state.id));
  assert.throws(() => request(other.event_id));
  state.selected = state.id;
  state.data["/api/account/me"] = me;
  assert.throws(() => request(state.id));
  state.data["/api/account/me"] = { ...account, status: "disabled" };
  assert.throws(() => request(state.id));
  state.data["/api/account/me"] = account;
  noAdmission(state);
  assert.throws(() => request(state.id));
});

test("多场分别使用同一账号的对应主页，待审批者读不到目标场", async () => {
  const state = await example(2);
  teamOpening(state);
  const second = await addSecond(state);
  assert.notEqual(state.home.poster.title, second.poster.title);
  const selected = new URL(findPath(second.event_id), origin);
  assert.equal(selected.searchParams.get("event"), second.event_id);
  assert.equal(selected.searchParams.size, 1);
  const legacy = new URL(oldActivityPath(second.event_id), origin);
  assert.equal(legacy.searchParams.get("mode"), "activity");
  assert.equal(legacy.searchParams.get("event"), selected.searchParams.get("event"));
  noAdmission(state);
  assert.deepEqual(
    state.data["/api/events"].joined.map((row) => row.state),
    ["pending", "active"],
  );
  const get = (id) => responseFor(state, new URL(homePath(id), origin), "GET").json;
  assert.throws(() => get(state.id));
  assert.equal(get(second.event_id).event_id, second.event_id);
});

test("星球只交付本场获准的名字，推荐号不能用于另一场或待审用户", async () => {
  const state = await example(2);
  const next = await addSecond(state);
  const get = (id, query = "") =>
    responseFor(state, new URL("/api" + planetPath(id) + query, origin), "GET").json;
  const hidden = get(state.id);
  assert(!hidden.visible);
  assert.deepEqual(hidden.items, []);
  allowMember(state, state.id, "小桐");
  assert.throws(() => get(state.id, "?review=" + next.event_id));
  const people = get(state.id);
  assert(people.visible && people.items[0].display_name === "小桐");
  const query = "?review=" + people.items[0].recommendation_id;
  assert.deepEqual(get(state.id, query), people);
  assert.throws(() => get(next.event_id));
  state.selected = next.event_id;
  allowMember(state, next.event_id, "阿棠");
  assert.equal(get(next.event_id).items[0].display_name, "阿棠");
  assert.throws(() => get(next.event_id, query));
  assert.throws(() => get(state.id));
  state.selected = state.id;
  noAdmission(state);
  assert.throws(() => get(state.id, query));
});

test("关闭对话找人后，旧星球的推荐号不能再读，活动问题仍然开放", async () => {
  const state = await example(2);
  const roster = new URL("/api" + planetPath(state.id), origin);
  allowMember(state, state.id, "阿棠");
  const person = responseFor(state, roster, "GET").json.items[0];
  state.home.assistants.people = false;
  assert(state.home.assistants.activity);
  assert.throws(() => responseFor(state, roster, "GET"));
  roster.searchParams.set("review", person.recommendation_id);
  assert.throws(() => responseFor(state, roster, "GET"));
});

test("活动结束后助手只读，未授权的历史记录与星球都不可读", async () => {
  const state = await example(4);
  assert(state.home.ended);
  assert.equal(state.home.recommend.state, "history");
  assert(!state.home.assistants.people && !state.home.assistants.activity);
  assert.throws(() => responseFor(state, new URL("/api" + planetPath(state.id), origin), "GET"));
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
