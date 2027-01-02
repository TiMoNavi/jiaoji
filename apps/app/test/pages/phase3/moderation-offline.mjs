// node --import tsx --test --test-concurrency=1 apps/app/test/pages/phase3/moderation-offline.mjs
// 只校验虚构场景和业务回执，不启动页面服务或请求外部资源。
import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { moderationCase, reply, pathFor } from "./moderation-fixtures.mjs";
import { reviewModeration } from "./moderation-panel.mjs";

const read = (state, path, role = "host") => reply(state, role, "GET", path);
const choice = (decision, version = 1) => ({ decision, version, request_id: randomUUID() });
const decide = (state, row, body, role = "host") =>
  reply(state, role, "POST", pathFor(state, row) + "/decision", body);

for (const decision of ["hide", "keep"]) {
  test("三类原文、主办决定和本人回查一致 · " + decision, async () => {
    assert.equal(typeof reviewModeration, "function");
    const state = await moderationCase();
    for (const row of state.rows) {
      const path = pathFor(state, row);
      const before = read(state, path).json;
      assert.equal(before.status, "pending");
      assert(!Object.hasOwn(before, "reporter_id"));
      assert(!Object.hasOwn(before, "body"));
      const result = decide(state, row, choice(decision)).json;
      assert.equal(result.version, 2);
      assert.equal(result.status, decision === "hide" ? "hidden" : "kept");
      assert.deepEqual(read(state, path, "member").json, result);
      assert.equal(decide(state, row, choice("hide")).status, 409);
      const notice = state.notices.find((item) => item.target.target_id === row.id);
      assert.equal(notice.target.version, 2);
      assert.equal(notice.item.kind, "report_result");
    }
    assert.equal(state.notices.length, 3);
    assert.equal(state.saved.length, 3);
    assert.equal(state.host.event.id, state.participant.event.home.event_id);
    assert.notEqual(
      state.host.test.member["/api/account/me"].id,
      state.participant.member["/api/account/me"].id,
    );
    const live = decision === "keep" ? 1 : 0;
    assert.equal(read(state, state.host.base + "/posts", "member").json.items.length, live);
    assert.equal(state.team.data.teams.length, live);
    assert.equal(state.board.data.entries.length, live);
  });
}

test("普通成员、越场、错误服务和撤销管理权限都拿不到管理内容", async () => {
  const state = await moderationCase();
  const [post, team] = state.rows;
  const root = state.host.base + "/content-reports";
  assert.equal(read(state, root + "?scope=manage", "member").status, 403);
  assert.equal(read(state, root + "?scope=mine", "member").json.items.length, 1);
  assert.equal(decide(state, post, choice("keep"), "member").status, 403);
  assert.equal(read(state, root + "/" + team.id, "member").status, 404);
  assert.equal(read(state, pathFor(state, post).replace(post.event_id, randomUUID())), null);
  state.revoked = true;
  assert.equal(read(state, pathFor(state, team)).status, 403);
  assert.equal(decide(state, team, choice("keep")).status, 403);
  assert.deepEqual(state.saved, []);
});

test("他人的举报只进入本场管理队列，不进入我的记录、详情和通知", async () => {
  const state = await moderationCase();
  const post = state.rows[0];
  state.own.delete(post.id);
  const list = state.host.base + "/content-reports";
  assert.equal(read(state, list + "?scope=manage").json.items.length, 1);
  assert.equal(read(state, list + "?scope=mine", "member").json.items.length, 0);
  assert.equal(read(state, pathFor(state, post), "member").status, 404);
  assert.equal(decide(state, post, choice("keep")).json.status, "kept");
  assert.equal(state.notices.length, 0);
});

test("写入中断与成功后丢回执分别处理，只有保存成功才收到通知", async () => {
  const state = await moderationCase();
  const row = state.rows[0];
  state.outage = "before";
  assert.equal(decide(state, row, choice("hide")).status, 503);
  assert.equal(read(state, pathFor(state, row)).json.status, "pending");
  assert.equal(state.notices.length, 0);
  state.outage = "after";
  assert.equal(decide(state, row, choice("hide")).status, 503);
  assert.equal(read(state, pathFor(state, row)).json.status, "hidden");
  const path = state.host.base + "/notifications/" + state.notices[0].item.id;
  assert.equal(read(state, path + "/open", "member").json.target.target_id, row.id);
  assert.equal(reply(state, "member", "POST", path + "/read").status, 204);
  assert.equal(read(state, state.host.base + "/notifications", "member").json.unread_count, 0);
  assert.equal(state.notices.length, 1);
  assert.equal(state.saved.length, 1);
});
