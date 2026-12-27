// node --test --test-concurrency=1 scripts/e2e/inbox.test.mjs
// 只回放虚构的 HTTP 响应，不加载联调配置、网关或数据库。
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInbox } from "./inbox.mjs";
import { rehearsal } from "./inbox-fixture.mjs";
import { createInbox, runStep, verifyEndingReminder } from "./inbox-checks.mjs";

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

test("九类通知的两场都避开最后 24 小时，定时导出提醒不能混入收件箱", async () => {
  const { host, member, peer } = rehearsal();
  const request = host.request;
  const ends = [];
  host.request = (url, options) => {
    if (url === "/api/events" && options.method === "POST") {
      ends.push(Date.parse(options.body.ends_at));
    }
    return request(url, options);
  };
  await runInbox(host, member, async () => peer, { clock });
  assert.equal(ends.length, 2);
  for (const end of ends) assert.ok(end > Date.now() + 24 * 3600_000);
});

const ending = {
  ...note,
  kind: "export_ending",
  title: "活动将在 24 小时内结束，请按需导出报名资料",
};
const details = { status: "available", target: { ...target, kind: ending.kind } };

test("结束提醒只投给管理者，等待投递后能打开，普通成员不能查看", async () => {
  const host = actor(page(), page(ending), details);
  const member = actor(page());
  const get = member.request;
  member.request = (path, options) =>
    path === root + "/" + ending.id + "/open" ? { status: 404 } : get(path, options);
  await verifyEndingReminder(host, member, event.id, clock);
  assert.equal(host.calls.length, 3);
  assert.equal(member.calls.length, 1);
});

test("到期提醒不能漏发、重复、错投、带出内容或指向另一场", async () => {
  const run = (host, member = actor(page())) => verifyEndingReminder(host, member, event.id, clock);
  await assert.rejects(run(actor(page(), page(), page())), /超时/);
  await assert.rejects(run(actor(page(ending, { ...ending, id: randomUUID() }))), /重复/);
  await assert.rejects(run(actor(page(ending), details), actor(page(ending))), /普通成员/);
  await assert.rejects(run(actor(page({ ...ending, title: privateText }))), /固定提示/);
  const wrong = { ...details, target: { ...details.target, event_id: randomUUID() } };
  await assert.rejects(run(actor(page(ending), wrong)), /目标/);
  await assert.rejects(run(actor(page(ending), details), actor(page(), details)), /404/);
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
