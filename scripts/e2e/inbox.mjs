import { changeMember, draft, join, publish, send } from "./registration-client.mjs";
import { createInbox, ensure, runStep } from "./inbox-checks.mjs";
import {
  groupedIntroductions,
  home,
  introduce,
  phase,
  plaza,
  postReport,
  projectReport,
  schedule,
  team,
} from "./inbox-actions.mjs";

// 三人两场只核对业务通知，避免后台在结束前的 24 小时内另发导出提醒。
const twoDays = { durationHours: 48 };

async function prepare(host, member, peer, clock) {
  const event = await publish(await draft(host, "站内通知", "approval", twoDays));
  const inbox = createInbox(event, [host, member, peer], clock);
  await send(peer, inbox.root, "GET", 403);
  await join(event, member, "pending");
  await join(event, peer, "pending");
  await inbox.verify();
  return { event, host, member, peer, inbox };
}

async function reject({ event, member, peer, inbox }) {
  await changeMember(event, member, "reject");
  await changeMember(event, member, "reject", 404);
  const id = await inbox.collect("approval", [member], event.id, 1);
  await inaccessible(peer, inbox.root, id);
  await inbox.read(member, id);
  await inbox.read(member, id);
}

async function approve({ event, inbox }, actor, version) {
  await changeMember(event, actor, "approve");
  await changeMember(event, actor, "approve");
  await inbox.collect("approval", [actor], event.id, version);
}

async function inaccessible(actor, root, id) {
  await send(actor, root + "/" + id + "/open", "GET", 404);
  await send(actor, root + "/" + id + "/read", "POST", 404);
  await send(actor, root + "?cursor=" + id, "GET", 404);
}

async function isolate({ host, member, peer, inbox }, oldId, clock) {
  await inaccessible(peer, inbox.root, oldId);
  const other = await publish(await draft(host, "另一场通知", "open", twoDays));
  await join(other, member, "active");
  const elsewhere = createInbox(other, [host, member], clock);
  await send(host, other.path, "PATCH", 200, { announcement: "另一场的纸灯集合" });
  const id = await elsewhere.collect("announcement", [member], other.id, 1);
  await inaccessible(host, inbox.root, id);
  await inaccessible(member, inbox.root, id);
  await inaccessible(member, elsewhere.root, oldId);
  await inbox.pages(member);
  await inbox.pages(peer);
  await inbox.read(member, oldId);
  await inbox.readAll(host);
  await inbox.readAll(member);
  await elsewhere.verify();
  await elsewhere.readAll(member);
  await inbox.verify();
}

async function revoke({ peer, member, event, inbox }, reportId, resultId, teamId) {
  await changeMember(event, peer, "remove");
  await changeMember(event, peer, "remove");
  inbox.mask(peer);
  await inbox.collect("approval", [peer], event.id, 2);
  await inbox.blocked(peer, reportId, "forbidden");
  await inbox.blocked(peer, teamId, "forbidden");
  await inbox.blocked(member, resultId, "expired");
}

async function scenario({ host, member, register, step, clock, limit }) {
  const peer = limit(await step("注册虚构参与者", register));
  const room = await step("新场与待审批权限", () => prepare(host, member, peer, clock));
  await step("审批拒绝", () => reject(room));
  await step("再次申请并通过", async () => {
    await join(room.event, member, "pending");
    await approve(room, member, 2);
  });
  await step("主页公告及撤下", () => home(room));
  await step("另一位参与者获批", () => approve(room, peer, 1));
  const post = await step("广场公告及撤下", () => plaza(room));
  const current = await step("切换时段", () => phase(room));
  await step("收藏日程调场", () => schedule(room));
  const application = await step("申请入队与处理", () => team(room));
  const group = await step("合并介绍、整组已读、撤回与忽略不回信", () =>
    groupedIntroductions(room),
  );
  const result = await step("跳过后重试、本人撤回再发、先放着与同意", () => introduce(room, group));
  await step("广场举报处理", () => postReport(room));
  const report = await step("项目举报处理", () => projectReport(room));
  await step("分页与跨人跨场已读", () => isolate(room, post, clock));
  await step("被移出后核验旧消息", () => revoke(room, report, result, application));
  await step("恢复自动时段", () => phase(room, current));
  await step("最终收件人、去重与已读复核", () => room.inbox.verify());
}

// 总限时还覆盖登录和每次 HTTP 请求。超时后不再发起任何后续动作。
export async function runInbox(alice, bob, register, { clock, budgetMs = 150000 } = {}) {
  let current = "准备",
    closed = false,
    timer;
  const limit = (actor) => ({
    id: actor.id,
    async request(path, options) {
      ensure(!closed, "联调已结束");
      return actor.request(path, options);
    },
  });
  function step(label, task) {
    current = label;
    ensure(!closed, "联调已结束");
    return runStep(label, task);
  }
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("站内通知总耗时超限，停在" + current)), budgetMs);
  });
  try {
    await Promise.race([
      scenario({ host: limit(alice), member: limit(bob), register, step, clock, limit }),
      deadline,
    ]);
  } finally {
    closed = true;
    clearTimeout(timer);
  }
}

export async function verifyInbox(alice, bob) {
  const { register, step } = await import("./http.mjs");
  await runInbox(alice, bob, () => register("inbox-peer", "折页工坊丙"));
  step("九类站内通知经网关核对目标、合并、撤回、重复投递、过期权限和已读隔离");
}
