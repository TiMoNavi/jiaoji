/** B03：每种报名规则都单独建场，用网关实际返回的资格、职责和人数验收。 */
import { check as assert, send } from "./registration-client.mjs";

const studentId = "E2E203";
const participantName = "纸桥来宾";
const school = "纸桥学院";
const oneSeatWithoutQueue = { capacity: 1, waitlist_enabled: false };

const read = (actor, path) => send(actor, path, "GET", 200);
const joinPath = (event) => `/api/invites/${event.code}/join`;
const memberPath = (event, person) => `${event.path}/members/${person.id}`;
const rosterPath = (event) => `${event.path}/roster`;

async function draft(host, title, policy, options = {}) {
  const now = Date.now();
  const form = {
    title: "纸桥工坊 · " + title,
    description: "本地联调的虚构报名活动",
    location: "纸桥学院",
    organizer_name: "联调甲",
    starts_at: new Date(now + 3600_000).toISOString(),
    ends_at: new Date(now + 7200_000).toISOString(),
    join_policy: policy,
    ...options,
  };
  const { id } = await send(host, "/api/events", "POST", 201, form);
  return { host, id, policy, path: `/api/events/${id}` };
}

async function publish(event) {
  const result = await send(event.host, event.path + "/publish", "POST", 200);
  assert(result.status === "published" && result.code, "发布后应取得邀请码");
  assert(result.join_policy === event.policy, "发布时更改了入场规则");
  return { ...event, code: result.code };
}

function importList(
  event,
  admits,
  { status = 200, name = participantName, method = "student_code" } = {},
) {
  const csv = `姓名,学号,单位,身份\n${name},${studentId},${school},嘉宾、工作人员`;
  return send(event.host, rosterPath(event) + "/import", "POST", status, {
    filename: "纸桥来宾.csv",
    content: Buffer.from(csv).toString("base64"),
    mapping: { 姓名: "name", 学号: "student_id", 单位: "org", 身份: "duty" },
    methods: [method],
    informed: true,
    admits,
  });
}

async function prepareList(event, admits) {
  const result = await importList(event, admits);
  assert(result.added === 1 && !result.issues.length, "应成功导入唯一一名来宾");
  const { items } = await send(event.host, rosterPath(event) + "/credentials", "POST", 200, {
    kind: "code",
  });
  const ticket = items.find((item) => item.student_id === studentId);
  assert(ticket?.secret, "未取得本场的学号核验码");
  const live = await publish(event);
  return { ...live, secret: ticket.secret };
}

async function verifyListMode(event, person, admits) {
  const lookup = await read(person, "/api/roster/lookup?code=" + event.code);
  assert(lookup.event_id === event.id && lookup.admits === admits, "参与者看到的名单用途错误");
  assert(lookup.methods.includes("student_code"), "未显示学号加码核验");
}

function claim(event, person, status = 200, secret = event.secret) {
  return send(person, "/api/roster/claim", "POST", status, {
    invite_code: event.code,
    method: "student_code",
    student_id: studentId,
    secret,
  });
}

async function verified(event, person, admitted) {
  const result = await claim(event, person);
  assert(result.state === "claimed" && result.event_id === event.id, "核验结果没有对应本场认领");
  assert(result.admitted === admitted, "核验结果没有区分认领和入场");
  assert(
    result.prefill?.name === participantName && result.prefill.role === school,
    "预填资料不符",
  );
  return result.prefill;
}

async function participants(event) {
  const { items } = await read(event.host, event.path + "/members");
  return items.filter((row) => row.user_id !== event.host.id);
}

async function checkMember(event, person, state, duties = []) {
  const rows = (await participants(event)).filter((row) => row.user_id === person.id);
  if (!state) assert(!rows.length, "拒绝或预填后不应生成报名记录");
  else {
    const [row] = rows;
    assert(rows.length === 1 && row.state === state, "报名状态或记录条数不符");
    assert(
      row.role === "member" &&
        row.duties.length === duties.length &&
        duties.every((duty) => row.duties.includes(duty)),
      "名单不得越权授予职责",
    );
  }
  await send(person, event.path + "/activities", "GET", state === "active" ? 200 : 404);
}

async function join(event, person, state) {
  const result = await send(person, joinPath(event), "POST", 200);
  assert(result.state === state, "普通报名返回了错误状态");
}

async function verifyPrefill(host, person, policy) {
  const event = await prepareList(await draft(host, policy + " 只填资料", policy), false);
  await verifyListMode(event, person, false);
  await send(host, event.path, "PATCH", 409, { join_policy: "roster" });
  assert((await read(host, event.path)).join_policy === policy, "只填资料时不能改成仅名单");
  const prefill = await verified(event, person, false);
  if (policy === "open") {
    const { profile } = await read(person, "/api/me/onboarding");
    assert(profile?.role !== school, "未经本人确认就保存了名单资料");
  }
  await send(person, rosterPath(event) + "/mine", "PUT", 204, prefill);
  assert(
    (await read(person, "/api/me/onboarding")).profile?.role === school,
    "本人确认后预填未生效",
  );
  await checkMember(event, person, null);
  if (policy === "open") {
    await join(event, person, "active");
  } else {
    await join(event, person, "pending");
    await checkMember(event, person, "pending");
    await send(host, memberPath(event, person), "PATCH", 204, { action: "reject" });
    await join(event, person, "pending");
    await send(host, memberPath(event, person), "PATCH", 204, { action: "approve" });
  }
  await checkMember(event, person, "active");
}

async function verifyAdmission(host, person, other, policy) {
  // 首次导入省略 admits，兼容旧客户端；另一场显式选直通。
  const event = await prepareList(
    await draft(host, policy + " 名单直通", policy),
    policy === "open" ? undefined : true,
  );
  await verifyListMode(event, person, true);
  const ordinary = policy === "open" ? "active" : "pending";
  await join(event, other, ordinary);
  if (ordinary === "pending") {
    await send(host, event.path, "PATCH", 409, { join_policy: "roster" });
    assert((await read(host, event.path)).join_policy === "approval", "待审时切成了仅名单");
  }
  await checkMember(event, other, ordinary);
  await verified(event, person, true);
  await verified(event, person, true);
  await checkMember(event, person, "active", ["guest"]);
  await send(person, rosterPath(event), "PATCH", 403, { admits: false });
  const current = await read(host, event.path);
  assert(current.member_count === (policy === "open" ? 2 : 1), "重复认领不应多占席位");
  assert((await read(host, rosterPath(event))).claimed === 1, "同一人应只认领一行");
}

async function verifyRosterOnly(host, person) {
  const pending = await draft(host, "仅名单", "roster");
  await send(host, pending.path + "/publish", "POST", 409);
  const saved = await read(host, pending.path);
  assert(saved.status === "draft" && saved.code === null, "无有效名单的场次不应发布或发码");
  await importList(pending, false, { status: 409 });
  const empty = await importList(pending, true, { name: "" });
  assert(empty.added === 0 && empty.issues.length === 1, "缺少姓名的行不应进入名单");
  await send(host, pending.path + "/publish", "POST", 409);
  const event = await prepareList(pending, true);
  await send(host, rosterPath(event), "PATCH", 409, { admits: false });
  await importList(event, true, { method: "email", status: 409 });
  await verifyListMode(event, person, true);
  await send(person, joinPath(event), "POST", 403);
  const missed = await claim(event, person, 200, event.secret + "-invalid");
  assert(
    missed.state === "not_found" && missed.admitted === false && missed.prefill === null,
    "未通过核验时不应放行或透露预填",
  );
  await checkMember(event, person, null);
  await verified(event, person, true);
  await checkMember(event, person, "active", ["guest"]);
  await send(host, event.path, "PATCH", 200, { join_policy: "open" });
  await checkMember(event, person, "active", ["guest"]);
}

async function verifyGate(host, person, other, title, options) {
  // 满员场额外验证先认领、后改用途时，重试可以入场，不能补发原名单上的职责。
  const retry = Boolean(options.capacity);
  const event = await prepareList(await draft(host, title, "open", options), !retry);
  if (retry) {
    await join(event, other, "active");
    await verified(event, person, false);
  }
  await send(person, joinPath(event), "POST", 409);
  await checkMember(event, person, null);
  if (retry) await send(host, rosterPath(event), "PATCH", 204, { admits: true });
  await verifyListMode(event, person, true);
  await verified(event, person, true);
  await verified(event, person, true);
  await checkMember(event, person, "active", retry ? [] : ["guest"]);
  const { member_count } = await read(host, event.path);
  assert(member_count === (options.capacity ? 2 : 1), title + "时名单直通人数不符");
}

async function verifyHardStops(host, person) {
  const removed = await prepareList(await draft(host, "移出", "open"), true);
  await join(removed, person, "active");
  await send(host, memberPath(removed, person), "PATCH", 204, { action: "remove" });
  await send(person, joinPath(removed), "POST", 403);
  await claim(removed, person, 403);
  await checkMember(removed, person, "removed");

  const ongoing = await draft(host, "提前结束", "open", {
    starts_at: new Date(Date.now() - 3600_000).toISOString(),
  });
  const ended = await prepareList(ongoing, true);
  await send(host, ended.path + "/end", "POST", 200);
  await send(person, joinPath(ended), "POST", 410);
  await claim(ended, person, 410);
  await checkMember(ended, person, null);
}

async function verifyPendingSwitch(host, first, second, queue) {
  const options = queue ? { capacity: 1 } : oneSeatWithoutQueue;
  const event = await publish(await draft(host, "待审改直进", "approval", options));
  await join(event, first, "pending");
  await join(event, second, "pending");
  await join(event, first, "pending");
  assert((await read(host, event.path)).pending_count === 2, "重复申请不应重复占位");
  await send(host, event.path, "PATCH", 200, { join_policy: "open" });
  const current = await read(host, event.path);
  assert(
    current.join_policy === "open" &&
      current.member_count === 1 &&
      current.pending_count === Number(!queue) &&
      current.waitlisted_count === Number(queue),
    "审核改为直接报名，满员后原申请的去向不符",
  );
  await checkMember(event, first, "active");
  await checkMember(event, second, queue ? "waitlisted" : "pending");
}

async function verifyLastSeat(host, people, policy) {
  const event = await publish(await draft(host, policy + " 最后一席", policy, oneSeatWithoutQueue));
  const approval = policy === "approval";
  if (approval) {
    for (const person of people) await join(event, person, "pending");
  }
  const attempts = people.map((person) =>
    approval
      ? host.request(memberPath(event, person), { method: "PATCH", body: { action: "approve" } })
      : person.request(joinPath(event), { method: "POST" }),
  );
  const results = await Promise.all(attempts);
  const winner = results.findIndex(({ status }) => status === (approval ? 204 : 200));
  assert(winner >= 0 && results[1 - winner].status === 409, "最后一个名额应恰有一人成功");
  await checkMember(event, people[winner], "active");
  await checkMember(event, people[1 - winner], approval ? "pending" : null);
  const current = await read(host, event.path);
  assert(
    current.member_count === 1 && current.pending_count === Number(approval),
    "最后一席的入场和待审人数不符",
  );
}

async function verifyDefaultQueue(host, first, second, policy) {
  const event = await publish(await draft(host, policy + " 默认候补", policy, { capacity: 1 }));
  const approval = policy === "approval";
  await join(event, first, approval ? "pending" : "active");
  await join(event, second, approval ? "pending" : "waitlisted");
  if (approval) {
    await send(host, memberPath(event, first), "PATCH", 204, { action: "approve" });
    await checkMember(event, second, "pending");
    await send(host, memberPath(event, second), "PATCH", 204, { action: "approve" });
  }
  await join(event, second, "waitlisted");
  await checkMember(event, first, "active");
  await checkMember(event, second, "waitlisted");
  const current = await read(host, event.path);
  assert(
    current.member_count === 1 && current.pending_count === 0 && current.waitlisted_count === 1,
    "满员时应只有一人入场、一人候补",
  );
  const row = (await participants(event)).find((item) => item.user_id === second.id);
  assert(row?.waitlisted_at && row.joined_at === null, "候补记录不应算作已经入场");
  await send(second, event.path + "/home", "GET", 404);
  const updated = await send(host, event.path, "PATCH", 200, { capacity: 2 });
  assert(updated.member_count === 2 && updated.waitlisted_count === 0, "加名额后应自动递补");
  await checkMember(event, second, "active");
}

export async function verifyEnrollment(host, other, runtime) {
  const { register, step } = runtime ?? (await import("./http.mjs"));
  const person = await register("entrant", "联调丁");
  for (const policy of ["open", "approval"]) {
    await verifyPrefill(host, person, policy);
    await verifyAdmission(host, person, other, policy);
  }
  await verifyRosterOnly(host, person);
  step("谁能来与名单用途六种组合，核对预填、职责、待审核、只限名单和互斥规则");
  await verifyGate(host, person, other, "暂停", { registration_paused: true });
  await verifyGate(host, person, other, "满员", oneSeatWithoutQueue);
  await verifyGate(host, person, other, "截止", {
    join_deadline: new Date(Date.now() - 3600_000).toISOString(),
  });
  await verifyHardStops(host, person);
  step("普通报名受暂停、满员和截止限制，名单改直通可重试；移出和结束两路都不放行");
  for (const queue of [false, true]) await verifyPendingSwitch(host, person, other, queue);
  for (const policy of ["open", "approval"]) {
    await verifyLastSeat(host, [person, other], policy);
    await verifyDefaultQueue(host, person, other, policy);
  }
  step("最后一席关闭候补时并发只进一人，默认满员排队，加名额后入场，审核改为直接报名保留顺序");
}
