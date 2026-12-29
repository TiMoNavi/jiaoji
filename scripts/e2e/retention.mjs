import { expiryHosts } from "./restart.mjs";
/** 仅在独立联调库运行。只改本轮两个虚构活动的时间，不改系统时钟。 */
import { randomUUID } from "node:crypto";
import { send } from "./registration-client.mjs";
import { verify } from "./onsite-client.mjs";
import { step, until } from "./http.mjs";
import { waitForServices } from "./services.mjs";

const needs = (id) => "/api/match/events/" + id + "/needs";

async function createNeed(actor, id) {
  return send(actor, needs(id), "POST", 200, {
    request_id: randomUUID(),
    text: "在本场交流纸桥配重方案",
    visibility: "recommendation_only",
  });
}

async function movePastExpiry(sql, id) {
  const now = Date.now();
  const end = new Date(now - 31 * 86400_000).toISOString();
  const start = new Date(now - 32 * 86400_000).toISOString();
  const rows = await sql`update event.events
    set info = info || jsonb_build_object('starts_at', ${start}::text, 'ends_at', ${end}::text)
    where id = ${id} and status = 'published' returning id`;
  verify(rows.length === 1, "本轮活动未能进入清理窗口");
}

async function historicalChat(sql, id, user, text) {
  // 旧找人记录直接造一份，不连接 LibreChat，不产生模型调用。
  const [chat] = await sql`insert into agent.conversations (module, event_id, user_id)
    values ('people', ${id}, ${user}) returning id`;
  await sql`insert into agent.messages (conversation_id, seq, role, content)
    values (${chat.id}, 1, 'user', ${text})`;
  return chat.id;
}

async function chatsClean(sql, gone, kept) {
  const [row] = await sql`select
    not exists(select 1 from agent.conversations where id = ${gone}) as removed,
    not exists(select 1 from agent.messages where conversation_id = ${gone}) as cleared,
    exists(select 1 from agent.messages where conversation_id = ${kept} and content = '另一场交流') as intact`;
  return row.removed && row.cleared && row.intact;
}

async function registrationTotal(actor, id) {
  const result = await send(actor, "/api/reports/events/" + id);
  const admission = result.sections.find((section) => section.title === "报名");
  return admission?.metrics.find((item) => item.label === "名单认领")?.value;
}

async function rosterClean(sql, id) {
  const [row] = await sql`select
    not exists(select 1 from roster.entries where event_id = ${id}) as cleared,
    not exists(select 1 from roster.rosters where event_id = ${id}) as gone`;
  return row.cleared && row.gone;
}

async function recommendationsClean(sql, id, home) {
  const [row] = await sql`select
    not exists(select 1 from match.needs where event_id = ${id}) as cleared,
    exists(select 1 from match.need_totals where event_id = ${id} and total = 1) as counted,
    not exists(select 1 from match.meeting_feedback where event_id = ${home}) as meetings,
    not exists(select 1 from match.sharing_feedback where event_id = ${home}) as shares,
    exists(select 1 from match.feedback_totals where event_id = ${home}) as frozen`;
  return row.cleared && row.counted && row.meetings && row.shares && row.frozen;
}

async function independentContact(sql, room) {
  const [row] = await sql`select
    exists(select 1 from contact.introduction_totals
      where event_id = ${room.id} and sent = 1 and accepted = 1) as counted,
    exists(select 1 from contact.contact_grants
      where requester_id = ${room.member.id} and target_id = ${room.peer.id} and status = 'accepted'
      and event_id is null and message is null and supplemented is false
      and recommendation_id is null and request_id is null
      and requester_admission_id is null and target_admission_id is null) as detached`;
  return row.counted && row.detached;
}

async function activityClean(sql, id) {
  const [row] = await sql`select
    not exists(select 1 from activity.activity_feedback where event_id = ${id}) as cleared,
    exists(select 1 from activity.feedback_totals where event_id = ${id}) as counted`;
  return row.cleared && row.counted;
}

async function advance(sql, host, id, room) {
  verify((await registrationTotal(host, id)) === "1 / 1", "缺少名单认领样例");
  await createNeed(host, id);
  const keptNeed = await createNeed(room.member, room.other.id);
  const old = await historicalChat(sql("agent"), room.id, room.peer.id, "旧场的问答");
  const current = await historicalChat(sql("agent"), room.other.id, room.member.id, "另一场交流");
  await movePastExpiry(sql("event"), id);
  await movePastExpiry(sql("event"), room.id);
  const result = await send(host, needs(id));
  verify(!result.writable && result.items.length === 0, "清理前仍能读写已到期需要");
  await send(host, "/api/events/" + id + "/roster", "GET", 410);
  return { old, current, keptNeed };
}

async function verifyOther(room, keptNeed) {
  const list = await send(room.member, needs(room.other.id));
  verify(list.writable && list.items.some((item) => item.id === keptNeed.id), "另一场的需要被清除");
  const page = await send(room.member, room.other.path + "/home");
  verify(page.profile.state === "published", "本人跨场沿用的画像被清除");
}

export async function verifyExpiry(sql, host, id, room, restart) {
  const { old, current, keptNeed } = await advance(sql, host, id, room);
  step("B32 模拟两场满 30 天，后台清理前已经不能读取明细");
  await Promise.all(expiryHosts.map(restart));
  await waitForServices();
  await until("过期对话删除且其他场完整", () => chatsClean(sql("agent"), old, current));
  await until("已交换的联系脱离过期活动", () => independentContact(sql("contact"), room));
  await until("活动评价已汇总", () => activityClean(sql("activity"), room.id));
  await restart("match");
  await waitForServices();
  await until("推荐和反馈先汇总再清理", () => recommendationsClean(sql("match"), id, room.id));
  await until("名单明细已清除", () => rosterClean(sql("roster"), id));
  verify((await registrationTotal(host, id)) === "1 / 1", "清理丢失名单匿名汇总");
  await verifyOther(room, keptNeed);
  step(
    "B32 重启后实际清理对话、评价、介绍来源、需要和名单，保留汇总、独立联系、个人画像与另一场记录",
  );
}
