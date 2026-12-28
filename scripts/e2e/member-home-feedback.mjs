import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { send } from "./registration-client.mjs";
import { configureRole, section, verify } from "./onsite-client.mjs";

const feedback = (room) => room.path + "/activities/feedback";
const match = (room) => "/api/match/events/" + room.id;
const report = (room) => "/api/reports/events/" + room.id;
const download = (room, name) => report(room) + "/export?table=" + encodeURIComponent(name);
const columns = {
  报名表: '"姓名","状态","身份","入场时间","班级","报名答卷"',
  签到: '"姓名","签到时间","方式","到场状态","班级","报名答卷"',
};

async function introduce({ id, member, peer }) {
  const path = "/api/contacts/requests";
  const { id: grant } = await send(member, path, "POST", 201, {
    event_id: id,
    target_id: peer.id,
    request_id: randomUUID(),
    message: "想听听你的纸桥方案",
  });
  await send(member, match({ id }) + "/meetings/" + grant, "GET", 404);
  const supplement = { action: "append", message: "尤其想请教折叠步骤" };
  await send(member, path + "/" + grant, "PATCH", 200, supplement);
  await send(peer, path + "/" + grant, "PATCH", 200, { decision: "accepted" });
  return "/meetings/" + grant;
}

async function meeting(room) {
  const { member, peer, admin, other } = room;
  const suffix = await introduce(room);
  const path = match(room) + suffix;
  const read = async (who, answer) => {
    verify(isDeepStrictEqual(await send(who, path), { answer }), "见面反馈不是本人单独作答");
  };
  const write = async (who, answer) => {
    const response = await send(who, path, "PUT", 200, { answer });
    verify(isDeepStrictEqual(response, { answer }), "提交反馈后返回了其他内容");
  };
  await read(member, "unknown");
  await write(member, "not_met");
  await read(peer, "unknown");
  await write(peer, "not_helpful");
  await read(member, "not_met");
  await write(member, "helpful");
  await read(peer, "not_helpful");
  await read(member, "helpful");
  await send(admin, path, "GET", 404);
  await send(member, match(other) + suffix, "GET", 404);
  return path;
}

async function sharing(room, published_at) {
  const { member, peer, other } = room;
  const path = match(room) + "/sharing";
  const original = { willingness: "unknown", saved: false, copied: false, shared: false };
  const intent = await send(member, path, "PUT", 200, { willingness: "yes" });
  verify(isDeepStrictEqual(intent, { ...original, willingness: "yes" }), "愿意分享不代表已经分享");
  const action = (action, status) =>
    send(member, path + "/actions", "POST", status, { action, published_at });
  await action("copied", 409);
  const saved = await action("saved", 200);
  verify(isDeepStrictEqual(saved, { ...intent, saved: true }), "未公开的主页不能记为复制成功");
  const shared = await action("shared", 200);
  verify(isDeepStrictEqual(shared, { ...saved, shared: true }), "本人确认分享未记录");
  verify(isDeepStrictEqual(await send(peer, path), original), "分享记录串人");
  verify(
    isDeepStrictEqual(await send(member, match(other) + "/sharing"), original),
    "分享记录串场",
  );
}

const vote = { version: 0, opinion: "again", topic: "venue" };
const blank = (state) => ({ state, version: 0, opinion: null, topic: null });

export async function beforeEnd(room, at) {
  const path = await section("双方回应", () => meeting(room));
  await section("分享意愿", () => sharing(room, at));
  const current = await send(room.member, feedback(room));
  verify(isDeepStrictEqual(current, blank("upcoming")), "结束前开放了活动评价");
  await send(room.member, feedback(room), "PUT", 409, vote);
  return path;
}

export async function opinions(room) {
  const { member, peer, admin, host, other } = room;
  const url = feedback(room);
  await send(host, url, "GET", 403);
  await send(admin, url + "?user_id=" + member.id, "GET", 400);
  const expected = { ...vote, version: 1, state: "open" };
  const next = { ...vote, opinion: "improve" };
  const submit = (input) => send(member, url, "PUT", 200, input);
  verify(isDeepStrictEqual(await submit(vote), expected), "本人的评价未保存");
  verify(isDeepStrictEqual(await submit(vote), expected), "重复提交改变评价");
  await send(member, url, "PUT", 409, next);
  for (const person of [admin, peer]) {
    verify(isDeepStrictEqual(await send(person, url), blank("open")), "评价泄露给他人");
  }
  const updated = await submit({ ...next, version: 1 });
  verify(isDeepStrictEqual(updated, { ...next, version: 2, state: "open" }), "修改评价未生效");
  verify(isDeepStrictEqual(await send(member, url), updated), "本人看不到自己的修改");
  verify(isDeepStrictEqual(await send(member, feedback(other)), blank("upcoming")), "评价串场");
}

export function checkAggregate(sections, title) {
  const group = sections.filter((item) => item.title === title);
  const metrics = [{ label: "分档人数", value: "少于 5" }];
  verify(isDeepStrictEqual(group, [{ title, metrics }]), "小样本反馈汇总泄露或缺失");
}

// 这场只有固定的虚构昵称和空答卷，列值都不含换行、逗号或引号。
export function checkCsv(text, name = "报名表") {
  const [header, ...rows] = text
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split(/\r?\n/);
  verify(header === columns[name], "导出列不符");
  const lines = rows.map((line) => line.split(","));
  verify(
    lines.some(([name]) => name === '"折页同学"'),
    "导出缺少已入场成员",
  );
  for (const parts of lines) {
    verify(
      parts.length === 6 && parts.every((field) => /^"[^"]*"$/.test(field)),
      "导出夹带多余字段",
    );
    verify(parts[4] === '""' && parts[5] === '""', "导出带入本场没有收集的资料");
  }
  return lines;
}

function verifyRows(rows, table) {
  const names = rows.map(([name]) => name).sort();
  const attendees = ['"折页同学"', '"折页会务"', '"折页伙伴"'].sort();
  verify(isDeepStrictEqual(names, attendees), "导出与真实入场名单不一致");
  if (table === "签到") {
    const [name, at, method, status] = rows[0];
    verify(
      name === '"折页同学"' && status === '"已签到"' && at !== '""' && method !== '""',
      "签到导出缺少已到者或签到时间与方式",
    );
    verify(
      rows.slice(1).every((row) => row[3] === '"未签到"' && row[1] === '""' && row[2] === '""'),
      "未到者有签到记录",
    );
  }
}

async function exported(room, actor, table) {
  const file = await actor.request(download(room, table), { method: "GET" });
  verify(
    file.status === 200 && /^text\/csv\b/.test(file.headers.get("content-type")),
    "导出未返回 CSV",
  );
  verify(/\bno-store\b/i.test(file.headers.get("cache-control")), "导出可能被缓存");
  verifyRows(checkCsv(file.data, table), table);
}

async function manager(room, actor) {
  const title = "见面与分享反馈";
  const summary = await send(actor, match(room) + "/feedback/summary");
  checkAggregate(summary.sections, title);
  verify(Object.keys(summary).length === 1 && summary.sections.length === 1, "反馈汇总含多余明细");
  const overview = await send(actor, report(room));
  checkAggregate(overview.sections, title);
  checkAggregate(overview.sections, "活动评价");
  verify(
    !overview.sections.some((item) => item.title.includes("暂时不可用")),
    "报表数据源未完整接通",
  );
  verify(
    Object.keys(overview).length === 2 &&
      Object.keys(columns).every((name) => overview.tables.includes(name)) &&
      !overview.tables.some((name) => /见面|分享|评价|反馈/.test(name)),
    "反馈不应有明细导出",
  );
  for (const table of Object.keys(columns)) await exported(room, actor, table);
  for (const table of ["活动评价", "见面与分享反馈"])
    await send(actor, download(room, table), "GET", 404);
}

async function restricted(room, actor, status) {
  await send(actor, report(room), "GET", status);
  for (const table of [...Object.keys(columns), "报名名单"])
    await send(actor, download(room, table), "GET", status);
  await send(actor, match(room) + "/feedback/summary", "GET", 403);
}

export async function reports(room) {
  await section("创建者", () => manager(room, room.host));
  await section("在任管理员", () => manager(room, room.admin));
  await restricted(room, room.member, 403);
  await restricted(room, room.bob, 404);
  await configureRole(room, room.host, room.admin, ["staff"]);
  await restricted(room, room.admin, 403);
  const other = await send(room.host, match(room.other) + "/feedback/summary");
  checkAggregate(other.sections, "见面与分享反馈");
}

export async function afterRemoval(room, meetingPath) {
  await send(room.member, meetingPath, "GET", 403);
  await send(room.peer, meetingPath, "GET", 404);
  await send(room.member, feedback(room), "GET", 404);
  await send(room.member, match(room) + "/sharing", "GET", 403);
  await restricted(room, room.member, 404);
}
