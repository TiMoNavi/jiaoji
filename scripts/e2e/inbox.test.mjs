// node --test --test-concurrency=1 scripts/e2e/inbox.test.mjs
// 只回放虚构的 HTTP 响应，不加载联调配置、网关或数据库。
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInbox } from "./inbox.mjs";
import { rehearsal } from "./inbox-fixture.mjs";
import { createInbox, runStep } from "./inbox-checks.mjs";

const event = { id: randomUUID() };
event.path = "/api/events/" + event.id;
const root = event.path + "/notifications";
const read = "2030-08-14T09:55:00.000Z";
const note = {
  id: randomUUID(),
  kind: "approval",
  title: "你的报名状态有更新",
  occurred_at: "2030-08-14T09:50:00.000Z",
  read_at: null,
};
const target = { event_id: event.id, kind: "approval", target_id: event.id, version: 1 };
const available = { status: "available", target };
const privateText = "纸舟工作室的虚构联络号";
const clock = { pause: async () => {}, attempts: 3 };
const page = (...items) => ({
  items,
  unread_count: items.filter((item) => !item.read_at).length,
  next_cursor: null,
});

function actor(...responses) {
  const calls = [];
  return {
    calls,
    id: randomUUID(),
    async request(path, { method }) {
      calls.push([method, path]);
      const data = responses.shift();
      if (data === undefined) throw Error(privateText);
      return {
        status: data === null ? 204 : 200,
        data,
        headers: new Headers({ "cache-control": "no-store" }),
      };
    },
  };
}

function receive(user, other = actor(page())) {
  const inbox = createInbox(event, [user, other], clock);
  return inbox.collect("approval", [user], event.id, 1);
}

test("只等待真实新增的消息，领取后复核归属，重复标记已读保留首次时间", async () => {
  const seen = page({ ...note, read_at: read });
  const user = actor(page(), page(note), available, null, seen, null, seen);
  const inbox = createInbox(event, [user], clock);
  const id = await inbox.collect("approval", [user], event.id, 1);
  assert.equal(id, note.id);
  await inbox.read(user, id);
  await inbox.read(user, id);
  assert.deepEqual(user.calls, [
    ["GET", root + "?limit=50"],
    ["GET", root + "?limit=50"],
    ["GET", root + "/" + id + "/open"],
    ["POST", root + "/" + id + "/read"],
    ["GET", root + "?limit=50"],
    ["POST", root + "/" + id + "/read"],
    ["GET", root + "?limit=50"],
  ]);
});

test("漏发会标明具体步骤，网络失败不回显请求或响应", async () => {
  const empty = actor(page(), page(), page());
  await assert.rejects(
    runStep("再申请", () => receive(empty)),
    /再申请.*超时/,
  );
  assert.equal(empty.calls.length, 3);
  for (const user of [
    actor(),
    actor({ ...page(note), secret: privateText }),
    actor(page({ ...note, title: privateText })),
  ]) {
    await assert.rejects(
      runStep("拒绝报名", () => receive(user)),
      (error) =>
        error.message.includes("拒绝报名") &&
        !error.message.includes(privateText) &&
        !error.message.includes(event.id),
    );
  }
});

test("同一条重复投递、错投本人以外的账号、未读数不符均失败", async () => {
  await assert.rejects(receive(actor(page(note, note))), /重复/);
  await assert.rejects(receive(actor(page(note, { ...note, id: randomUUID() }))), /重复/);
  await assert.rejects(receive(actor(page(note), available), actor(page(note))), /误投/);
  await assert.rejects(receive(actor({ ...page(note), unread_count: 0 })), /未读/);
});

test("打开目标必须对应原活动、来源、版本与类型，不得附带正文或无关字段", async () => {
  for (const change of [
    { event_id: randomUUID() },
    { kind: "phase" },
    { target_id: randomUUID() },
    { version: 2 },
    { reason: privateText },
  ]) {
    await assert.rejects(
      receive(actor(page(note), { status: "available", target: { ...target, ...change } })),
    );
  }
  for (const change of [
    { ...note, body: privateText },
    { ...note, id: privateText },
    { ...note, occurred_at: privateText },
  ]) {
    await assert.rejects(receive(actor(page(change), available)));
  }
  await assert.rejects(receive(actor(page(note), { ...available, channels: [privateText] })));
});

test("失效与无权限必须区分，也不得靠说明文字泄露详情", async () => {
  const gone = { status: "expired", message: "这条通知的内容已失效，请回活动查看最新信息。" };
  const user = actor(gone, gone, { ...gone, target }, { ...gone, message: privateText });
  const inbox = createInbox(event, [user], clock);
  await inbox.blocked(user, note.id, "expired");
  await assert.rejects(inbox.blocked(user, note.id, "forbidden"));
  await assert.rejects(inbox.blocked(user, note.id, "expired"));
  await assert.rejects(inbox.blocked(user, note.id, "expired"));
});

test("三人两场通过公开请求回放九类通知，涵盖两次举报、重发、撤下与权限失效", async () => {
  const { host, member, peer, opens } = rehearsal();
  await runInbox(host, member, async () => peer, { clock });
  assert.deepEqual(Object.fromEntries(opens), {
    approval: 4,
    announcement: 6,
    phase: 5,
    schedule: 1,
    team_request: 1,
    team_result: 1,
    introduction: 2,
    introduction_result: 1,
    report_result: 2,
  });
});

test("联调限时覆盖登录，超时指出步骤，迟到的注册不能触发建场", async () => {
  let release;
  const register = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const host = actor();
  await assert.rejects(
    runInbox(host, actor(), register, { clock, budgetMs: 5 }),
    /超限.*注册虚构参与者/,
  );
  release(actor());
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(host.calls.length, 0);
});

test("缓存和跨收件人的已读变化也会被拦下", async () => {
  const cached = {
    request: async () => ({
      status: 200,
      data: page(note),
      headers: new Headers({ "cache-control": "private" }),
    }),
  };
  await assert.rejects(receive(cached), /缓存/);
  const owner = actor(page(note), available, null, page({ ...note, read_at: read }));
  const another = { ...note, id: randomUUID() };
  const peer = actor(page(another), available, page({ ...another, read_at: read }));
  const request = peer.request;
  peer.request = (path, settings) =>
    path.includes(note.id) ? Promise.resolve({ status: 404 }) : request(path, settings);
  const inbox = createInbox(event, [owner, peer], clock);
  await inbox.collect("approval", [owner, peer], event.id, 1);
  await assert.rejects(inbox.read(owner, note.id), /已读状态/);
});
