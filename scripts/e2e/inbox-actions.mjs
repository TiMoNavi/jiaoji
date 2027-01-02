import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { ensure } from "./inbox-checks.mjs";
import { send } from "./registration-client.mjs";

export async function home({ event, host, member, peer, inbox }) {
  const announcement = "折页工坊请自备一张纸";
  const edit = { announcement, announcement_revision: 0 };
  const save = (change) => send(host, event.path, "PATCH", 200, change);
  const invite = () => send(peer, "/api/invites/" + event.code);
  for (const sent of [await save(edit), await save(edit)]) {
    ensure(
      sent.announcement_revision === 1 &&
        sent.announcement_public === false &&
        sent.announcement_recipient_count === 1,
      "公告版本、范围或收件人数不符",
    );
  }
  // 发送者和待审的另一位都不能收到，已报名的人仍能从本场主页看到。
  const id = await inbox.collect("announcement", [member], event.id, 1);
  ensure(
    (await send(member, event.path + "/home")).announcement === announcement,
    "成员未看到公告",
  );
  ensure((await invite()).announcement === "", "站内公告出现在邀请页");
  await inbox.read(member, id);
  const publicEdit = await save({ announcement_public: true, announcement_revision: 1 });
  ensure(publicEdit.announcement_revision === 2, "公开范围变更没有更新版本");
  ensure((await invite()).announcement === announcement, "选择公开后邀请页缺少公告");
  await inbox.reopen(member, id, "announcement", event.id, 1);
  await inbox.verify();
  await save({ announcement: "", announcement_revision: 2 });
  ensure((await invite()).announcement === "", "邀请页残留已撤下的公告");
  ensure(
    (await send(member, event.path + "/home")).announcement === "",
    "成员首页残留已撤下的公告",
  );
  await inbox.blocked(member, id, "expired");
  await inbox.verify();
}

export async function plaza({ event, host, member, peer, inbox }) {
  const path = event.path + "/posts";
  const content = { body: "广场公告，纸舟展台开始布置", image_ids: [] };
  const post = await send(host, path, "POST", 201, { kind: "announcement", ...content });
  await send(host, path + "/" + post.id, "PATCH", 200, content);
  const id = await inbox.collect("announcement", [member, peer, host], post.id, 1);
  await send(host, path + "/" + post.id, "DELETE", 204);
  await inbox.blocked(member, id, "expired");
  return id;
}

export async function phase({ event, host, member, peer, inbox }, previous) {
  const path = event.path + "/phases";
  const snapshot = await send(member, path);
  const body = { revision: snapshot.revision, phase_id: previous ? null : "during" };
  const result = await send(host, path + "/switch", "POST", 200, body);
  await send(host, path + "/switch", "POST", 409, body);
  const audience = previous ? [host, member] : [host, member, peer];
  ensure(result.revision === snapshot.revision + 1, "切换时段版本不符");
  const id = await inbox.collect("phase", audience, event.id, result.revision);
  if (previous) await inbox.blocked(host, previous, "expired");
  return id;
}

async function activity({ host, event }, kind, config) {
  const root = event.path + "/activities";
  const board = await send(host, root, "POST", 201, { kind, config });
  const path = root + "/" + board.id;
  async function act(actor, action, input, replay = false) {
    const request = { action, input, request_id: randomUUID() };
    const { data } = await send(actor, path + "/actions", "POST", 200, request);
    if (replay) await send(actor, path + "/actions", "POST", 200, request);
    return data;
  }
  return { id: board.id, version: board.version, path, act };
}

export async function schedule(room) {
  const { member, host, inbox } = room;
  const slot = {
    id: randomUUID(),
    title: "纸船合影",
    track: "体验区",
    location: "一厅",
    starts_at: new Date(Date.now() + 3_900_000).toISOString(),
    ends_at: null,
    speaker: "",
    description: "",
  };
  const board = await activity(room, "schedule", { items: [slot] });
  const favorite = (on) => board.act(member, "favorite", { item_id: slot.id, on });
  await favorite(true);
  const edit = { version: board.version, config: { items: [{ ...slot, location: "三厅" }] } };
  const changed = await send(host, board.path, "PATCH", 200, edit);
  await send(host, board.path, "PATCH", 409, edit);
  ensure(changed.version === board.version + 1, "调场版本没有递增");
  const id = await inbox.collect("schedule", [member], board.id, changed.version);
  await favorite(false);
  await inbox.blocked(member, id, "expired");
}

export async function team(room) {
  const { member, peer, inbox } = room;
  const { act } = await activity(room, "team");
  const squad = await act(member, "create", { name: "折页队", recruiting: "找一位会装帧的队友" });
  const team_id = squad.my_team_id;
  const applied = await act(peer, "apply", { team_id, note: "会做纸质封面" }, true);
  const application_id = applied.teams.find((row) => row.id === team_id)?.my_application?.id;
  ensure(application_id, "申请人找不到本次入队申请");
  const id = await inbox.collect("team_request", [member], application_id, 1);
  await act(member, "accept", { team_id, user_id: peer.id, application_id }, true);
  const result = await inbox.collect("team_result", [peer], application_id, 2);
  await inbox.blocked(member, id, "expired");
  return result;
}

const requests = "/api/contacts/requests";
const invitation = "想请教纸船折法，现场请找折页队";

async function request({ event, peer }, sender, message) {
  const input = {
    event_id: event.id,
    request_id: randomUUID(),
    target_id: peer.id,
    message,
  };
  const grant = await send(sender, requests, "POST", 201, input);
  ensure(
    grant.id && grant.status === "pending" && grant.already_sent === false,
    "未新建待处理申请",
  );
  const replay = await send(sender, requests, "POST", 200, input);
  ensure(replay.id === grant.id && replay.already_sent, "重复发送创建了新介绍");
  return { id: grant.id, input };
}

async function decide(peer, grantId, decision) {
  const path = requests + "/" + grantId;
  await send(peer, path, "PATCH", 200, { decision });
  await send(peer, path, "PATCH", 409, { decision });
}

function correspondence({ member, peer }) {
  return send(member, "/api/contacts/inbox?peer_id=" + peer.id);
}

async function unchangedAfterSkip(room, before) {
  ensure(isDeepStrictEqual(before, await correspondence(room)), "跳过或重试改变了发件箱");
  const recipient = await send(room.peer, requests + "?event_id=" + room.event.id);
  ensure(
    isDeepStrictEqual(recipient, { incoming: [], outgoing: [] }),
    "跳过或重试后收件人又看到待处理申请",
  );
  await room.inbox.verify();
}

async function retryThenWithdraw(room, { grantId, input, before }) {
  // 原请求号重放与换号重试都不能暴露对方已经跳过，也不能替换原留言。
  const changed = { ...input, request_id: randomUUID(), message: "想请教折纸船的收尾方法" };
  for (const body of [input, changed]) {
    const receipt = await send(room.member, requests, "POST", 200, body);
    ensure(
      isDeepStrictEqual(receipt, { id: grantId, status: "pending", already_sent: true }),
      "跳过后重试没有只返回原申请的待处理回执",
    );
    await unchangedAfterSkip(room, before);
  }
  const path = requests + "/" + grantId;
  const result = await send(room.member, path, "PATCH", 200, { action: "withdraw" });
  ensure(result.id === grantId && result.status === "revoked", "发起人没有撤回原申请");
  const box = await correspondence(room);
  ensure(!box.outgoing.length && !box.contacts.length, "主动撤回后仍显示已申请或交换了联系");
  await room.inbox.verify();
}

export async function groupedIntroductions(room) {
  const { host, member, peer, inbox } = room;
  const { id: first, input } = await request(room, member, invitation);
  const id = await inbox.collect("introduction", [peer], first);
  const { id: second } = await request(room, host, "想邀请你来纸船展台交流布展经验");
  ensure(first !== second, "不同人的介绍共用了编号");
  const group = await inbox.pair(peer, id);
  await send(host, inbox.root + "/" + group.id + "/open", "GET", 404);
  await send(member, inbox.root + "/" + group.id + "/read", "POST", 404);
  await inbox.read(peer, group.id);
  await inbox.summary(peer);
  const result = await send(host, requests + "/" + second, "PATCH", 200, { action: "withdraw" });
  ensure(result.id === second && result.status === "revoked", "未撤回本人的介绍");
  await inbox.remaining(peer, group, first);
  const before = await correspondence(room);
  const [sent] = before.outgoing;
  ensure(
    before.outgoing.length === 1 &&
      !before.contacts.length &&
      sent.id === first &&
      sent.status === "pending" &&
      sent.message === invitation,
    "发件箱缺少原申请或已提前交付联系方式",
  );
  await decide(peer, first, "ignored");
  await inbox.resolved(peer, id);
  await inbox.blocked(peer, group.id, "expired");
  await unchangedAfterSkip(room, before);
  return { ...group, grantId: first, input, before };
}

export async function introduce(room, previous) {
  const { event, member, peer, inbox } = room;
  await retryThenWithdraw(room, previous);
  const { id: grant } = await request(room, member, invitation);
  ensure(grant !== previous.grantId, "重发复用了已撤回的申请");
  // 同一批次已有撤回和处理记录。新通知单独计数，打开时只进本场，不指向其他人。
  const id = await inbox.collect("introduction", [peer], event.id, 1);
  ensure(id !== previous.id && id !== previous.first.id, "重发复用了已失效的通知");
  await inbox.blocked(peer, previous.first.id, "expired");
  await inbox.blocked(peer, previous.id, "expired");
  await inbox.read(peer, previous.id);
  const pending = await send(peer, requests + "/" + grant, "PATCH", 200, { action: "defer" });
  ensure(pending.id === grant && pending.status === "pending", "先放着不应结束介绍");
  await inbox.verify();
  await inbox.summary(peer);
  await decide(peer, grant, "accepted");
  await inbox.resolved(peer, id);
  return inbox.collect("introduction_result", [member], grant);
}

async function report({ event, host, member, peer, inbox }, target) {
  const path = event.path + (target.activity_id ? "/activities" : "") + "/content-reports";
  const input = { request_id: randomUUID(), reason: "advertising", ...target };
  const filed = await send(peer, path, "POST", 201, input);
  const repeated = await send(peer, path, "POST", 201, input);
  ensure(repeated.id === filed.id && filed.status === "pending", "重复举报没有复用原记录");
  const detail = path + "/" + filed.id;
  const verdict = { request_id: randomUUID(), decision: "hide", version: 1 };
  await send(host, detail + "/decision", "POST", 200, verdict);
  await send(host, detail + "/decision", "POST", 200, verdict);
  const notice = await inbox.collect("report_result", [peer], filed.id, 2);
  const receipt = await send(peer, detail);
  ensure(receipt.status === "hidden" && receipt.version === 2, "举报人看不到本次处理结果");
  await send(member, detail, "GET", 404);
  return notice;
}

export async function postReport(room) {
  const path = room.event.path + "/posts";
  const post = await send(room.member, path, "POST", 201, {
    kind: "post",
    body: "虚构展位招募，请来折纸角",
    image_ids: [],
  });
  await report(room, { target_kind: "post", target_id: post.id });
  await send(room.member, path + "/" + post.id, "GET", 404);
}

export async function projectReport(room) {
  const board = await activity(room, "board");
  const data = await board.act(room.member, "submit", {
    title: "纸舟漂流",
    summary: "折页工坊展品",
    url: "",
  });
  const entry = data.entries[0];
  return report(room, { target_kind: "project", activity_id: board.id, target_id: entry.id });
}
