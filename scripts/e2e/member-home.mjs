/** 只通过网关读写虚构场次。原有两人只用来确认场外无权，避免另一场的身份与资料影响结果。 */
import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { changeMember, draft, join, publish, send } from "./registration-client.mjs";
import { act, configureRole, create, edit, section, verify } from "./onsite-client.mjs";
import { verifyHomeEligibility } from "./member-home-eligibility.mjs";
import { beforeEnd, opinions, reports, afterRemoval } from "./member-home-feedback.mjs";

const order = "schedule checkin team board contest tasks lottery plaza";
const label = "双厅搭桥赛";
const notice = "图纸已移到二楼";

async function people(alice, bob, register) {
  const one = (name, display) =>
    register("home-" + name + "-" + randomUUID().slice(0, 10), display);
  const host = await one("host", "折页主办");
  const admin = await one("admin", "折页会务");
  const member = await one("guest", "折页同学");
  const peer = await one("peer", "折页伙伴");
  const users = [alice, bob, host, admin, member, peer];
  verify(new Set(users.map((person) => person.id)).size === users.length, "虚构账号重复");
  return { host, admin, member, peer, alice, bob };
}

async function blocked(actor, room) {
  const data = await send(actor, room.path + "/home", "GET", 404);
  verify(data?.error?.code === "not_found" && Object.keys(data).length === 1, "未入场拿到活动首页");
}

async function prepare(actors) {
  const { host, admin, member, peer, alice } = actors;
  const base = await draft(host, label, "approval");
  await send(host, base.path, "PATCH", 200, {
    kind: "hackathon",
    starts_at: new Date(Date.now() - 600_000).toISOString(),
  });
  await blocked(host, base);
  const room = { ...actors, ...(await publish(base)) };
  await blocked(alice, room);
  for (const actor of [admin, peer, member]) {
    await join(room, actor, "pending");
    await blocked(actor, room);
    await changeMember(room, actor, "approve");
  }
  await configureRole(room, host, admin, ["admin"]);
  const other = await publish(await draft(host, "下一场", "open"));
  await join(other, member, "active");
  return { ...room, other: { ...other, member } };
}

function session(track, later) {
  const now = Date.now();
  return {
    id: randomUUID(),
    title: track + (later ? "复盘" : "搭桥"),
    track,
    location: track,
    speaker: "折页讲师",
    description: "纸桥实验",
    starts_at: new Date(now + (later ? 600_000 : -60_000)).toISOString(),
    ends_at: new Date(now + (later ? 1200_000 : 300_000)).toISOString(),
  };
}

async function boards(room) {
  const items = ["东厅", "西厅"].flatMap((track) => [session(track, false), session(track, true)]);
  await create(room, "schedule", { config: { items } });
  const checkin = await create(room, "checkin");
  const team = await create(room, "team");
  const board = await create(room, "board");
  await send(room.host, room.path, "PATCH", 200, { announcement: notice });
  return { ...room, team, board, checkin };
}

async function home(room, track = null, actor = room.member) {
  const query = track ? "?track=" + encodeURIComponent(track) : "";
  const result = await actor.request(room.path + "/home" + query, { method: "GET" });
  verify(result.status === 200, "入场后首页未返回成功");
  verify(/\bno-store\b/i.test(result.headers.get("cache-control")), "首页可能被缓存");
  const page = result.data;
  verify(
    page.event_id === room.id && page.track === track && !page.issues.length,
    "首页错场或部分不可用",
  );
  verify(page.slots.map((slot) => slot.kind).join(" ") === order, "八个入口顺序不符");
  verify(page.main.skippable && page.main.steps.length === 3 && page.main.button.label, "主线缺项");
  const actions = [...page.main.steps, page.main.button].map((action) => action.target);
  for (const item of page.slots.filter((slot) => slot.status === "closed")) {
    verify(!actions.includes(item.kind) && !item.focus && !item.activity, "主线残留已关闭的入口");
  }
  verify(page.plaza.album || !actions.includes("album"), "主线残留已关闭的相册");
  return page;
}

export function checkEntry(page, state, via) {
  const { profile, recommend, event_id } = page;
  const action = { empty: "start", draft: "resume", published: "page" }[state];
  verify(profile.state === state && profile.action === action, "画像进度不符");
  verify(recommend.via === via, "找人入口方向与本场状态不符");
  if (state === "published") {
    const status = via === "history" ? "history" : "available";
    verify(
      recommend.state === status && recommend.action === via && recommend.return_to === null,
      "发布后推荐未解锁",
    );
    return;
  }
  verify(recommend.state === "locked" && recommend.action === action, "未发布时推荐锁不符");
  verify(isDeepStrictEqual(recommend.return_to, { event_id, via }), "画像制作后返回位置不符");
}

function slot(page, kind) {
  return page.slots.find((item) => item.kind === kind);
}

async function tracks(room) {
  await send(room.member, room.path + "/home?track=a&track=b", "GET", 422);
  for (const track of ["东厅", "西厅"]) {
    const page = await home(room, track);
    const { current, next, mode } = page.schedule;
    verify(
      mode === "current" && current.title === track + "搭桥" && next.title === track + "复盘",
      "两个会场串了日程",
    );
    verify(
      page.poster.title.endsWith(label) &&
        page.poster.location === "折页小屋" &&
        page.announcement === notice,
      "海报或公告未更新",
    );
    verify(page.current_phase === "team" && page.main.button.target === "team", "本段应引导组队");
    verify(
      slot(page, "team").focus && slot(page, "team").activity.actions.includes("create"),
      "未发布画像也应能建队",
    );
    verify(
      slot(page, "plaza").status === "available" && slot(page, "contest").status === "closed",
      "广场或比赛开关不符",
    );
    checkEntry(page, "empty", "discover");
  }
}

async function phase(room, phase_id, active) {
  const root = room.path + "/phases";
  const { revision } = await send(room.member, root);
  const input = { revision, phase_id };
  await send(room.member, root + "/switch", "POST", 404, input);
  await send(room.admin, root + "/switch", "POST", 200, input);
  const actual = await send(room.member, root);
  const page = await home(room);
  verify(actual.current_phase === active && page.current_phase === active, "手动或自动切换未同步");
  verify(
    page.phase_version === revision + 1 && page.phase_version === actual.revision,
    "时段版本不一致",
  );
  verify(
    page.phases.length === 5 &&
      isDeepStrictEqual(
        page.phases.map((p) => p.id),
        actual.phases.map((p) => p.id),
      ),
    "首页没有沿用本场时段",
  );
  verify(
    page.recommend.goal === actual.phases.find((p) => p.id === active).goal,
    "本段找人目标未同步",
  );
  return page;
}

async function attendance(room) {
  const before = await home(room);
  const ready = slot(before, "checkin");
  verify(
    ready.activity.actions.includes("scan") && before.main.steps[0].progress === "pending",
    "没做画像也应能签到",
  );
  await act(room.admin, room.checkin, "mark", { user_id: room.member.id, present: true });
  const after = await home(room);
  const checked = slot(after, "checkin");
  verify(
    checked.status === "completed" && after.main.steps[0].progress === "done",
    "签到进度未同步",
  );
  const peer = await home(room, null, room.peer);
  verify(!slot(peer, "checkin").activity.checked_in, "个人签到串到别人");
}

async function switchGuide(room) {
  await act(room.member, room.team, "create", {
    name: "纸桥队",
    recruiting: "寻找会折纸的队友",
    gaps: ["纸桥结构"],
  });
  const joined = await home(room);
  checkEntry(joined, "empty", "team");
  verify(
    joined.main.steps[1].progress === "done" && joined.main.steps[2].progress === "suggested",
    "入队进度不符",
  );
  const demo = await phase(room, "demo", "demo");
  verify(demo.main.button.target === "board" && slot(demo, "board").focus, "没开比赛时应展示作品");
  await edit(room.admin, room.board, { open: false });
  const closed = slot(await home(room), "board");
  verify(
    closed.status === "closed" && !closed.focus && closed.activity === null,
    "关闭后残留旧入口",
  );
  const preview = await phase(room, "after", "after");
  verify(!preview.ended, "手动回顾提前结束了活动");
  checkEntry(preview, "empty", "history");
  checkEntry(await phase(room, null, "team"), "empty", "team");
}

export function checkMessages(summary, page) {
  const expected = { unread_count: page.unread_count, items: page.items.slice(0, 2) };
  verify(isDeepStrictEqual(summary, expected), "首页通知与收件箱不一致");
}

async function inbox(room, wait) {
  const root = room.path + "/notifications";
  for (let i = 0; i < 60; i++) {
    if (i) await wait(350);
    const page = await send(room.member, root);
    if (
      ["approval", "announcement", "phase"].every((kind) =>
        page.items.some((it) => it.kind === kind),
      )
    ) {
      const item = page.items.find((row) => row.kind === "phase");
      const link = await send(room.member, root + "/" + item.id + "/open");
      if (link.status === "expired") continue;
      verify(
        link.status === "available" &&
          link.target.event_id === room.id &&
          link.target.kind === "phase",
        "通知没有指向本场当前时段",
      );
      return page;
    }
  }
  verify(false, "未等到本场审批、公告和时段通知");
}

async function messages(room, wait) {
  const page = await inbox(room, wait);
  const root = room.path + "/notifications";
  checkMessages((await home(room)).notifications, page);
  const id = page.items[0].id;
  await send(room.peer, root + "/" + id + "/open", "GET", 404);
  await send(room.member, room.other.path + "/notifications/" + id + "/open", "GET", 404);
  await send(room.member, root + "/" + id + "/read", "POST", 204);
  const current = await send(room.member, root);
  verify(
    current.unread_count === page.unread_count - 1 && current.items[0].read_at,
    "未读数未随已读减少",
  );
  checkMessages((await home(room)).notifications, current);
  const other = await home(room.other);
  verify(
    other.poster.title.endsWith("下一场") && !other.announcement && !slot(other, "team").activity,
    "换场后还带着旧首页",
  );
  checkMessages(other.notifications, await send(room.member, room.other.path + "/notifications"));
  verify(
    !other.notifications.items.some((item) => page.items.some((row) => row.id === item.id)),
    "通知跨场",
  );
  checkEntry(other, "empty", "discover");
}

async function publishProfile(room) {
  const { member } = room;
  const base = "/api/me/profile";
  const first = await send(member, base + "/first-step");
  const draft = await send(member, base + "/first-step", "PUT", 200, {
    draft_version: first.draft_version,
    material_ids: [],
    interest: "用再生纸搭桥",
  });
  checkEntry(await home(room), "draft", "team");
  checkEntry(await home(room.other), "draft", "discover");
  const confirmed = await send(member, base + "/facts/confirm", "POST", 200, {
    facts: [draft.interest.id],
  });
  const published = await send(member, base + "/publish", "POST", 200, {
    public_page: false,
    request_id: randomUUID(),
    draft_version: confirmed.draft_version,
  });
  verify(!published.public_page && published.published_at, "本人发布版本或公开设置不符");
  checkEntry(await home(room), "published", "team");
  checkEntry(await home(room.other), "published", "discover");
  checkEntry(await home(room, null, room.peer), "empty", "discover");
  return published.published_at;
}

async function end(room) {
  await send(room.host, room.path + "/end", "POST");
  const page = await home(room);
  verify(
    page.ended && page.current_phase === "after" && page.schedule.mode === "recap",
    "结束后没有切到回顾",
  );
  verify(
    page.main.remaining_seconds === null && !slot(page, "team").activity.actions.includes("create"),
    "结束后仍可建队或倒计时",
  );
  checkEntry(page, "published", "history");
  checkEntry(await home(room, null, room.peer), "empty", "history");
}

async function revoke(room, meetingPath) {
  await changeMember(room, room.member, "remove");
  await blocked(room.member, room);
  await afterRemoval(room, meetingPath);
  checkEntry(await home(room.other), "published", "discover");
}

export async function runMemberHome(alice, bob, { register, step, wait = pause }) {
  const actors = await section("虚构成员", () => people(alice, bob, register));
  const base = await section("建场和审批", () => prepare(actors));
  await section("主页与实际操作", () => verifyHomeEligibility(actors, home, session));
  step("U02 破冰与签到独立，关闭的入口退出主线，招募、满员、会场和四项开放时间与真实操作一致");
  const room = await section("日程、组队和看板", () => boards(base));
  await section("双厅首页", () => tracks(room));
  await section("签到与进度", () => attendance(room));
  await section("切换主线", () => switchGuide(room));
  await section("本场通知", () => messages(room, wait));
  const at = await section("画像制作与返回", () => publishProfile(room));
  step("U02 审批后入场、双厅八格、签到与组队、主线和通知，画像发布后跨场沿用");
  const meetingPath = await section("介绍和分享", () => beforeEnd(room, at));
  await section("结束回顾", () => end(room));
  await section("本人评价", () => opinions(room));
  step("B30 见面、分享意愿和活动评价按本人、本场隔离");
  await section("汇总和导出", () => reports(room));
  step("B31 管理者只看受保护的反馈汇总，报名表和签到表限管理者导出");
  await section("移出后的权限", () => revoke(room, meetingPath));
  step("U02 活动结束回顾，移出丧失本场权限且另一场正常");
  return room;
}

export async function verifyMemberHome(alice, bob) {
  const { register, step } = await import("./http.mjs");
  return runMemberHome(alice, bob, { register, step });
}
