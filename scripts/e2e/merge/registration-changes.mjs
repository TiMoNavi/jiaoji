import { isDeepStrictEqual } from "node:util";
import { configureRole } from "../onsite-client.mjs";
import { draft, join, publish, send } from "../registration-client.mjs";
import { stage, verify } from "./registration-runtime.mjs";
import {
  checkInbox,
  receipts,
  retryWithoutDuplicates,
  silent,
  untilObserved,
} from "./registration-notices.mjs";
import { queueSnapshot } from "./registration-waitlist.mjs";

const edit = (event, fields) => send(event.host, event.path, "PATCH", 200, fields);
const memberPath = (event, person) => event.path + "/members/" + person.id;

export async function prepareRoom({ host, people }) {
  const [admin, attending, waiting, applicant, control] = people;
  const plan = await draft(host, "候补与通知", "open", { durationHours: 48 });
  await edit(plan, { capacity: 2, starts_at: null, ends_at: null, time_pending: true });
  const event = await publish(plan);
  for (const person of [admin, attending]) await join(event, person, "active");
  await configureRole(event, host, admin, ["admin"]);
  await join(event, waiting, "waitlisted");
  await edit(event, { join_policy: "approval" });
  for (const person of [applicant, control]) await join(event, person, "pending");
  const view = await send(host, event.path);
  verify(
    view.status === "published" &&
      view.info.time_pending &&
      !view.info.untimed &&
      view.member_count === 2 &&
      view.waitlisted_count === 1 &&
      view.pending_count === 2,
    "时间待定的场次未按预期接受报名",
  );
  return { event, admin, attending, waiting, applicant, control, notices: [] };
}

async function approve(event, person) {
  const { decision } = await send(event.host, memberPath(event, person), "PATCH", 202, {
    action: "approve",
    expected_state: "pending",
    undoable: true,
  });
  verify(
    decision.action === "approve" &&
      decision.by === event.host.id &&
      decision.id &&
      Number.isFinite(Date.parse(decision.due)),
    "没有取得可撤销的审核回执",
  );
  return decision;
}

export async function withdraw(runtime, { event, applicant, control }) {
  const decision = await approve(event, applicant);
  const before = await queueSnapshot(runtime, event);
  const pending = before.rows.find((row) => row.user_id === applicant.id);
  verify(
    pending?.state === "pending" && isDeepStrictEqual(pending.pending_decision, decision),
    "审核回执与数据库中的待执行决定不符",
  );
  await silent(runtime, event);
  await send(event.host, memberPath(event, applicant), "PATCH", 204, {
    action: "undo",
    decision_id: decision.id,
  });
  await silent(runtime, event);
  const later = await approve(event, control);
  verify(Date.parse(later.due) >= Date.parse(decision.due), "对照审核的生效时间早于撤销期限");
  return later;
}

export async function verifyUndo(runtime, room) {
  const { event, applicant, control, notices } = room;
  // 另一份更晚到期的申请必须真正经过后台审核。仅等待五秒不足以证明任务已经运行。
  const { rows, changes } = await untilObserved("更晚到期的对照审核没有生效", async () => {
    const state = await queueSnapshot(runtime, event);
    return (
      state.rows.some((row) => row.user_id === control.id && row.state === "waitlisted") && state
    );
  });
  const original = rows.find((row) => row.user_id === applicant.id);
  const history = changes.filter((row) => row.user_id === applicant.id);
  verify(
    original?.state === "pending" &&
      original.pending_decision === null &&
      history.length === 1 &&
      history[0].state === "pending",
    "已撤销的审核仍然更改了报名资格",
  );
  notices.push({ kind: "approval", version: 1, recipients: [control] });
  const sent = await receipts(runtime, event, notices);
  await checkInbox(event, applicant, []);
  await checkInbox(event, control, sent);
}

function schedule(hours) {
  const start = Date.now() + hours * 3_600_000;
  return {
    starts_at: new Date(start).toISOString(),
    ends_at: new Date(start + 172_800_000).toISOString(),
  };
}

async function change(runtime, room, patch, version) {
  const { event, admin, attending, notices } = room;
  const save = () => edit(event, patch);
  const { info } = await save();
  verify(
    Object.entries(patch).every(([name, value]) => info[name] === value),
    "修改时间或地点没有保存",
  );
  notices.push({ kind: "event_change", version, recipients: [admin, attending] });
  const sent = await retryWithoutDuplicates(runtime, event, notices, save);
  await checkInbox(event, attending, sent);
}

export async function verifyEdits(runtime, room) {
  await stage("定下时间", () => change(runtime, room, { ...schedule(24), time_pending: false }, 1));
  await stage("修改地点", () => change(runtime, room, { location: "折页东厅" }, 2));
  const both = { ...schedule(48), location: "折页西厅" };
  await stage("一次修改两项", () => change(runtime, room, both, 3));
  await checkInbox(room.event, room.waiting, []);
  await checkInbox(room.event, room.applicant, []);
}

const download = (event) =>
  "/api/reports/events/" + event.id + "/export?table=" + encodeURIComponent("报名表");

async function records(event, actor) {
  const file = await actor.request(download(event), { method: "GET" });
  verify(
    file.status === 200 &&
      /^text\/csv\b/.test(file.headers.get("content-type")) &&
      /\bno-store\b/i.test(file.headers.get("cache-control")),
    "没有收到不可缓存的报名表",
  );
  const [header, ...lines] = file.data
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split(/\r?\n/);
  verify(
    header === '"姓名","状态","身份","入场时间","班级","报名答卷"' &&
      lines.length === 5 &&
      new Set(lines.map((line) => line.split(",")[0])).size === 5 &&
      lines.every((line) => line.split(",").length === 6),
    "导出记录人数、状态或字段有误",
  );
  return lines.sort();
}

export async function cancelRoom(runtime, room) {
  const { event, admin, attending, waiting, applicant, control, notices } = room;
  const recipients = [admin, attending, waiting, applicant, control];
  const path = event.path + "/cancel";
  const body = { confirm: true, reason: "活动场地临时关闭" };
  await send(admin, path, "POST", 403, body);
  await send(event.host, path, "POST", 422, { confirm: false });
  const before = await queueSnapshot(runtime, event);
  const saved = await send(event.host, path, "POST", 200, body);
  verify(
    saved.status === "cancelled" && saved.cancellation?.reason === body.reason,
    "取消活动未保留首次确认的原因",
  );
  notices.push({ kind: "event_cancelled", version: 4, recipients });
  const sent = await retryWithoutDuplicates(runtime, event, notices, async () => {
    const again = await send(event.host, path, "POST", 200, { confirm: true });
    verify(isDeepStrictEqual(again, saved), "重复取消改写了场次或原因");
  });
  const current = sent.filter((message) => message.kind === "event_cancelled");
  for (const person of recipients) await checkInbox(event, person, current);
  verify(isDeepStrictEqual(before, await queueSnapshot(runtime, event)), "取消活动改变了报名记录");
  await join(event, applicant, 404);
}

export async function verifyExport(runtime, room) {
  const { event, admin, attending, waiting, applicant } = room;
  const prior = await stage("取消前管理员导出", () => records(event, admin));
  await stage("确认取消及投递", () => cancelRoom(runtime, room));
  const retained = await stage("取消后创建者导出", () => records(event, event.host));
  verify(isDeepStrictEqual(prior, retained), "创建者导出的报名表在取消后丢失或改变");
  for (const person of [admin, attending, waiting, applicant])
    await send(person, download(event), "GET", 404);
  return retained;
}

export async function verifyRegistrationChanges(runtime, group) {
  const room = await stage("准备时间待定的报名场次", () => prepareRoom(group));
  await stage("在期限内撤销审批", () => withdraw(runtime, room));
  await stage("核对撤销和对照审批", () => verifyUndo(runtime, room));
  await verifyEdits(runtime, room);
  const lines = await stage("取消与报名表权限", () => verifyExport(runtime, room));
  verify(
    lines.every((line) => !line.includes('"未知"')),
    "导出未显示真实报名状态",
  );
  verify(
    lines.filter((line) => line.split(",")[1] === '"候补"').length === 2,
    "取消保留的报名表没有标出两位候补",
  );
}
