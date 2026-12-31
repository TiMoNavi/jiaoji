import { randomUUID } from "node:crypto";
import { verifyMembershipLock } from "./membership-lock.mjs";
import { verifyRelayCapacity } from "./relay-capacity.mjs";
import { changeMember, draft, join, member, publish, send } from "../registration-client.mjs";
import { configure, mine, submit } from "../registration-forms.mjs";
import { changeDuringJoin, lastSeat } from "./registration-locks.mjs";
import { verifyWaitlistRace } from "./registration-waitlist.mjs";
import { verifyWaitlistReply } from "./registration-waitlist-reply.mjs";
import { verifyRegistrationChanges } from "./registration-changes.mjs";
import { participants, stage, verify, withLocalDatabase } from "./registration-runtime.mjs";
import { failClaim, failEligibility, failMessage } from "./registration-faults.mjs";
import {
  membershipChange,
  notification,
  noAdmission,
  oneAdmission,
  unchanged,
} from "./registration-records.mjs";

const question = { kind: "short_text", active: true, required: true };
const initial = [{ ...question, id: "color", label: "想用什么颜色的纸" }];
const expanded = [...initial, { ...question, id: "shape", label: "准备折什么形状" }];
const room = (host, name) => draft(host, name, "open", { durationHours: 48 });

async function accounts(register) {
  const prefix = "seat-" + randomUUID().slice(0, 8) + "-";
  const host = await register(prefix + "host", "纸艺工坊主办方");
  const people = [];
  // 仅准备账号时分组。报名不分批，也不让同一账号重试代替另一人。
  for (let offset = 0; offset < participants; offset += 5) {
    const batch = Array.from({ length: 5 }, (_, i) => offset + i + 1);
    const joined = await Promise.allSettled(batch.map((n) => register(prefix + n, "纸艺学员" + n)));
    verify(
      joined.every((item) => item.status === "fulfilled"),
      "虚构账号未全部注册",
    );
    people.push(...joined.map((item) => item.value));
  }
  const ids = [host, ...people].map((actor) => actor.id);
  verify(ids.every(Boolean) && new Set(ids).size === participants + 1, "准备账号时发生重复");
  return { host, people };
}

async function counts(event, active, pending) {
  const details = await send(event.host, event.path);
  verify(
    details.member_count === active && details.pending_count === pending,
    "活动页人数与入场记录不符",
  );
  return details;
}

async function contest(runtime, { host, people }) {
  const plan = await room(host, "最后一席");
  await send(host, plan.path, "PATCH", 200, { capacity: 1, waitlist_enabled: false });
  const event = await publish(plan);
  const { info } = await counts(event, 0, 0);
  verify(info.capacity === 1 && info.waitlist_enabled === false, "报名开始前未设一席并关闭候补");
  await noAdmission(runtime, event);
  const winner = await lastSeat(runtime, event, people);
  const settled = await oneAdmission(runtime, event, winner, "active");
  const other = people.find((person) => person.id !== winner.id);
  await join(event, winner, "active");
  await join(event, other, 409);
  await member(event, winner, "active");
  await member(event, other, null);
  await counts(event, 1, 0);
  await unchanged(runtime, event, settled);
}

function edit(event, patch) {
  return send(event.host, event.path, "PATCH", 200, patch);
}

async function pauseDuringJoin(runtime, host, person) {
  const event = await publish(await room(host, "途中暂停"));
  const result = await changeDuringJoin(runtime, event, person, () =>
    edit(event, { registration_paused: true }),
  );
  verify(
    result.error?.code === "conflict" && result.error.message === "主办方暂时停止了报名",
    "没有按新暂停状态拒绝报名",
  );
  await noAdmission(runtime, event);
  verify((await counts(event, 0, 0)).registration_paused, "主办方暂停未生效");
  await edit(event, { registration_paused: false });
  await join(event, person, "active");
  await oneAdmission(runtime, event, person, "active");
}

async function approvalDuringJoin(runtime, host, person) {
  const event = await publish(await room(host, "途中改为审批"));
  const result = await changeDuringJoin(runtime, event, person, () =>
    edit(event, { join_policy: "approval" }),
  );
  verify(result.value?.state === "pending", "入场方式改为审批时没有转为待审");
  verify((await counts(event, 0, 1)).join_policy === "approval", "审批方式未保存");
  await member(event, person, "pending");
  await failMessage(runtime, event, person, notification, true);
  await failMessage(runtime, event, person, membershipChange, true);
  await changeMember(event, person, "approve");
  await changeMember(event, person, "approve");
  await oneAdmission(runtime, event, person, "active", true);
  await counts(event, 1, 0);
}

export async function answer(event, person, version) {
  const answers = [{ question_id: "color", value: "蓝色" }];
  if (version === 2) answers.push({ question_id: "shape", value: "纸船" });
  const receipt = await submit(event, person, { version, submission_id: randomUUID(), answers });
  const view = await mine(event, person);
  verify(!receipt.replayed && view.form?.version === version && view.complete, "未完成本版必答题");
}

async function questionDuringJoin(runtime, host, person) {
  const plan = await room(host, "途中加必答题");
  await configure(plan, 0, initial);
  const event = await publish(plan);
  await answer(event, person, 1);
  const before = await noAdmission(runtime, event);
  const result = await changeDuringJoin(runtime, event, person, () =>
    configure(event, 1, expanded),
  );
  verify(
    result.error?.code === "conflict" && result.error.details?.registration_required === true,
    "新增必答题后没有要求补答",
  );
  await unchanged(runtime, event, before);
  const latest = await mine(event, person);
  verify(!latest.complete && latest.form.version === 2, "旧答卷被错误认作本版完整答卷");
  await answer(event, person, 2);
  await failEligibility(runtime, event, person);
  await failMessage(runtime, event, person, membershipChange);
  await join(event, person, "active");
  await oneAdmission(runtime, event, person, "active");
}

export async function credential(plan) {
  const root = plan.path + "/roster";
  const content = Buffer.from("姓名,学号\n纸艺来宾,DEMO-RACE").toString("base64");
  const imported = await send(plan.host, root + "/import", "POST", 200, {
    filename: "纸艺名单.csv",
    content,
    mapping: { 姓名: "name", 学号: "student_id" },
    methods: ["student_code"],
    informed: true,
    admits: true,
  });
  verify(imported.added === 1 && !imported.issues.length, "虚构名单未导入");
  const { items } = await send(plan.host, root + "/credentials", "POST", 200, { kind: "code" });
  verify(
    items.length === 1 && items[0].secret && items[0].student_id === "DEMO-RACE",
    "未取得核验码",
  );
  return { method: "student_code", student_id: items[0].student_id, secret: items[0].secret };
}

async function rosterDuringJoin(runtime, host, person) {
  const plan = await room(host, "途中改为名单直通");
  const ticket = await credential(plan);
  await configure(plan, 0, initial);
  const event = await publish(plan);
  const result = await changeDuringJoin(runtime, event, person, () =>
    edit(event, { join_policy: "roster" }),
  );
  verify(
    result.error?.code === "forbidden" && result.error.message.includes("名单"),
    "普通报名绕过了仅名单限制",
  );
  await noAdmission(runtime, event);
  verify((await counts(event, 0, 0)).join_policy === "roster", "仅名单方式未保存");
  const proof = { ...ticket, invite_code: event.code };
  const claim = (status) => send(person, "/api/roster/claim", "POST", status, proof);
  const { error } = await claim(409);
  verify(error?.details?.registration_required === true, "核验后没有提示补答");
  await answer(event, person, 1);
  await failClaim(runtime, event, person, proof);
  const accepted = await claim(200);
  verify(accepted.admitted && accepted.state === "claimed", "中断后不能重新认领");
  const final = await oneAdmission(runtime, event, person, "active");
  verify(
    !final.checks.length &&
      final.entries.length === 1 &&
      final.entries[0].claimed_by === person.id &&
      final.entries[0].claimed &&
      final.entries[0].status === "claimed",
    "重试后名单归属与入场状态不一致",
  );
}

async function blockParticipants(register) {
  const prefix = "blocks-" + randomUUID().slice(0, 8) + "-";
  const host = await register(prefix + "host", "纸艺体验主办方");
  const exiting = await register(prefix + "exit", "注销验证学员");
  const first = await register(prefix + "one", "北门学员");
  const second = await register(prefix + "two", "南门学员");
  const ids = [host, exiting, first, second].map((person) => person.id);
  verify(ids.every(Boolean) && new Set(ids).size === 4, "板块验证的虚构账号重复");
  const event = await publish(await room(host, "接龙最后一席"));
  for (const person of [exiting, first, second]) await join(event, person, "active");
  await counts(event, 3, 0);
  return { event, exiting, first, second };
}

async function verifyBlocks(runtime, register, step) {
  const group = await stage("准备独立的板块并发测试场次", () => blockParticipants(register));
  const { event, exiting, first, second } = group;
  await stage("判权和注销互斥", async () => {
    await verifyMembershipLock(runtime, event, exiting);
    await counts(event, 2, 0);
  });
  step("已观察到注销事务被本次判权事务直接阻塞。提交后该成员资格已清理，其余两人仍在场");
  await stage("接龙并发提交与旧回执", () => verifyRelayCapacity(runtime, event, first, second));
  step("两名成员同时等接龙场次锁，最后一席只给一人。重新入场后旧提交失效，空位可重新登记");
}

async function run(runtime) {
  const { register, step } = await import("../http.mjs");
  const group = await stage("准备主办方与 50 名虚构参加者", () => accounts(register));
  await stage("最后一席并发报名", () => contest(runtime, group));
  step(
    "50 个不同账号、50 个受限 PostgreSQL 连接同场等锁。入场 1 人、满员 49 人、成员与变更事件各 1 条",
  );
  await stage("满员候补和递补回滚", () => verifyWaitlistRace(runtime, group));
  step(
    "另 50 个受限连接同时等锁。1 人入场、49 人依次候补。中断递补整笔回滚，重复退出只补队首、送达一次",
  );
  await stage("改期、撤销、取消与导出", () => verifyRegistrationChanges(runtime, group));
  step(
    "改期、改地点、同时修改、取消各投递一条，重复提交不重发。撤销后无通知，取消后仅创建者可导出",
  );
  const { host, people } = group;
  await stage("报名途中暂停", () => pauseDuringJoin(runtime, host, people[0]));
  await stage("改为审批与审批事务中断", () => approvalDuringJoin(runtime, host, people[1]));
  await stage("新增必答题与入场事务中断", () => questionDuringJoin(runtime, host, people[2]));
  await stage("仅名单入场与认领事务中断", () => rosterDuringJoin(runtime, host, people[3]));
  step(
    "报名途中暂停、改审批、改必答题和改为仅名单均按新规则。5 次数据库故障未留下半份记录，重试成功",
  );
  await verifyBlocks(runtime, register, step);
  await stage("候补补交报名题", () => verifyWaitlistReply(runtime, group));
  step(
    "临时加必答题后，退出和存草稿均未递补。队首补答入场，同号重试只收到一次通知，后一人补答仍候补",
  );
}

export async function verifyRegistrationRace(sqlOf) {
  return stage("合并后报名检查", () => withLocalDatabase(sqlOf, run));
}
