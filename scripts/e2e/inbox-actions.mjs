import { randomUUID } from "node:crypto";
import { ensure } from "./inbox-checks.mjs";
import { send } from "./registration-client.mjs";

export async function home({ event, host, member, inbox }) {
  // 同时有一人还在等审批，公告不能发给他。
  const edit = { announcement: "折页工坊请自备一张纸" };
  await send(host, event.path, "PATCH", 200, edit);
  await send(host, event.path, "PATCH", 200, edit);
  const id = await inbox.collect("announcement", [host, member], event.id, 1);
  await send(host, event.path, "PATCH", 200, { announcement: "" });
  await inbox.blocked(host, id, "expired");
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

export async function introduce({ event, member, peer, inbox }, decision) {
  const path = "/api/contacts/requests";
  // 新账号只参加这一场。旧接口按共同活动找来源，新接口直接使用本场编号。
  const input = {
    event_id: event.id,
    request_id: randomUUID(),
    target_id: peer.id,
    message: "想请教纸船折法，现场请找折页队",
  };
  const grant = await send(member, path, "POST", 201, input);
  const replay = await send(member, path, "POST", 200, input);
  ensure(replay.id === grant.id && replay.already_sent, "重复发送创建了新介绍");
  const id = await inbox.collect("introduction", [peer], grant.id);
  await send(peer, path + "/" + grant.id, "PATCH", 200, { decision });
  await send(peer, path + "/" + grant.id, "PATCH", 409, { decision });
  await inbox.blocked(peer, id, "expired");
  if (decision === "ignored") return inbox.verify();
  return inbox.collect("introduction_result", [member], grant.id);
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
