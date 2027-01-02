/** 演示数据均为本轮创建。发现和按队伍缺口查找只用确定性证据，不发起对话。 */
import { randomUUID } from "node:crypto";
import { changeMember, draft, join, publish, send } from "./registration-client.mjs";
import { act, create, section, verify } from "./onsite-client.mjs";
import { first, confirm, publishPage, root as profile } from "./profile-needs-steps.mjs";
import {
  absent,
  discover,
  locked,
  proof,
  respond,
  root,
  shown,
  stale,
  teammates,
} from "./discovery-checks.mjs";
import { connections, limits, rejectOld } from "./discovery-contacts.mjs";
import { requireTopic } from "./discovery-application.mjs";

async function people(register) {
  const user = (role, name) => register("find-" + role + "-" + randomUUID().slice(0, 12), name);
  const host = await user("host", "路标主办");
  const seeker = await user("viewer", "林绘");
  const helper = await user("guide", proof.name);
  const writers = [];
  for (let index = 1; index <= 19; index++)
    writers.push(await user("note" + index, "导览员" + index));
  verify(
    new Set([host, seeker, helper, ...writers].map((person) => person.id)).size === 22,
    "虚构账号重复",
  );
  return { host, seeker, helper, writers };
}

async function openRoom(actors, alice, bob) {
  const { host, seeker, helper, writers } = actors;
  const plan = await draft(host, "巷口导览工作坊", "open");
  await send(host, plan.path, "PATCH", 200, {
    kind: "hackathon",
    starts_at: new Date(Date.now() - 600_000).toISOString(),
  });
  const event = await publish(plan);
  for (const person of [seeker, helper, ...writers]) await join(event, person, "active");
  const other = await publish(await draft(host, "地图分享会", "open"));
  await join(other, seeker, "active");
  const board = await create({ ...event, admin: host }, "team");
  const result = await act(seeker, board, "create", {
    name: "巷口队",
    recruiting: "一起做导览",
    gaps: ["室内定位", "木工雕刻"],
  });
  verify(result.my_team_id, "未做画像时不能建队");
  const phase = await send(seeker, event.path + "/phases");
  verify(phase.current_phase === "team", "本场未按组队时段开场");
  const room = { ...actors, ...event, phase, board, teamId: result.my_team_id };
  await send(alice, discover(room), "GET", 403);
  await send(bob, teammates(room), "GET", 403);
  const otherPhase = await send(seeker, other.path + "/phases");
  return { ...room, other: { ...other, seeker, phase: otherPhase } };
}

async function offer(actor, text, interest) {
  const page = await send(actor, first);
  const saved = await send(actor, first, "PUT", 200, {
    draft_version: page.draft_version,
    material_ids: [],
    offer: { text, category: "skill" },
    interest,
  });
  verify(saved.offer.text === text && !saved.offer.confirmed, "快填没有保留未确认状态");
  return [saved.offer, saved.interest];
}

async function release(actor, facts) {
  const confirmed = await confirm(actor, facts);
  await publishPage(actor, confirmed, false);
}

async function need(room, actor, text) {
  const entry = await send(actor, root(room) + "/needs", "POST", 200, {
    text,
    request_id: randomUUID(),
  });
  verify(
    entry.text === text && entry.visibility === "members" && entry.status === "active",
    "本场需要未对成员开放",
  );
  return entry;
}

async function prepare(room) {
  const { seeker, helper } = room;
  await locked(room);
  const mine = await offer(seeker, proof.mine, "观测彗星");
  const theirs = await offer(helper, proof.help, "排球训练");
  await locked(room);
  const own = await need(room, seeker, proof.need);
  const partner = await need(room, helper, proof.privateNeed);
  await section("本人确认与发布", () => release(seeker, mine));
  await absent(room);
  await absent(room, teammates(room));
  await absent(room, teammates(room) + "?gap=1");
  await section("候选人确认与发布", () => release(helper, theirs));
  return { ...room, own, partner };
}

function direction(room) {
  return discover(room) + "?direction=" + room.own.id;
}

async function privateReason(room) {
  const { seeker, helper, partner } = room;
  const publicCard = await shown(room, direction(room), "mutual");
  const base = root(room) + "/needs";
  await send(helper, base + "/" + partner.id, "PATCH", 200, {
    version: partner.version,
    visibility: "recommendation_only",
  });
  const visible = await send(seeker, base + "/members/" + helper.id);
  verify(visible.items.length === 0, "推荐专用需要出现在同场成员视图");
  await stale(room, publicCard);
  const card = await shown(room, direction(room));
  verify(card.recommendation_id !== publicCard.recommendation_id, "发布需要变化后复用了旧推荐号");
  const incomplete =
    "/api/match/people/" + helper.id + "?recommendation_id=" + card.recommendation_id;
  await send(seeker, incomplete, "GET", 400);
  await stale(room.other, card);
  await stale({ ...room, seeker: helper }, card);
  await absent(room.other);
  await send(seeker, discover(room) + "?direction=" + partner.id, "GET", 409);
  await send(seeker, discover(room) + "?direction=interest&direction=interest", "GET", 400);
  await shown(room, discover(room) + "?direction=interest", "member");
}

async function gaps(room) {
  const base = teammates(room);
  await send(room.seeker, base + "?gap=8", "GET", 400);
  await send(room.seeker, base + "?gap=7", "GET", 409);
  const old = await shown(room, base + "?gap=0");
  await act(room.seeker, room.board, "update", {
    team_id: room.teamId,
    gaps: ["木工雕刻", "室内定位"],
  });
  await stale(room, old);
  await rejectOld(room, old);
  // 队伍找人每小时只有三次曝光。换序后两个缺口各查一次，木工缺口也要有同场成员。
  await shown(room, base + "?gap=0", "member");
  await shown(room, base + "?gap=1");
}

async function changePhase(room) {
  const previous = await shown(room, discover(room));
  const path = room.path + "/phases";
  await send(room.host, path + "/switch", "POST", 200, {
    revision: room.phase.revision,
    phase_id: "build",
  });
  const phase = await send(room.seeker, path);
  verify(
    phase.current_phase === "build" && phase.revision > room.phase.revision,
    "活动时段没有更新",
  );
  const current = { ...room, phase };
  await stale(current, previous);
  await rejectOld(current, previous);
  await shown(current, discover(current));
  return current;
}

async function reenter(room) {
  const { helper } = room;
  const previous = await shown(room, discover(room));
  await changeMember(room, helper, "remove");
  await absent(room);
  await send(helper, discover(room), "GET", 403);
  await stale(room, previous);
  await changeMember(room, helper, "approve");
  await stale(room, previous);
  await rejectOld(room, previous);
  const current = await shown(room, discover(room));
  verify(current.recommendation_id !== previous.recommendation_id, "重回活动后仍复用旧推荐号");
}

async function permission(actor, granted) {
  const path = "/api/account/consents";
  const { policy_versions } = await send(actor, path);
  await send(actor, path + "/match", "PATCH", 204, {
    granted,
    policy_version: policy_versions.match,
  });
}

async function replaceNeed(room) {
  const card = await shown(room, direction(room));
  const path = root(room) + "/needs/" + room.own.id + "/stop";
  await send(room.seeker, path, "POST", 200, { version: room.own.version });
  await send(room.seeker, direction(room), "GET", 409);
  const ordinary = await shown(room, discover(room), "member");
  await requireTopic(room, ordinary);
  await stale(room, card);
  const own = await need(room, room.seeker, proof.need);
  verify(own.id !== room.own.id, "新需要复用了已停用的编号");
  await stale(room, card);
  return { ...room, own };
}

async function renew(room) {
  const previous = await shown(room, discover(room));
  await permission(room.helper, false);
  await absent(room);
  await stale(room, previous);
  await permission(room.helper, true);
  await stale(room, previous);
  await permission(room.seeker, false);
  await shown(room, discover(room));
  await permission(room.seeker, true);
}

async function react(room) {
  const directed = await shown(room, direction(room));
  await respond(room, directed, "skip");
  await absent(room, direction(room));
  const other = await shown(room, discover(room));
  await respond(room, other, "known");
  await absent(room);
  await absent(room, teammates(room));
  return other;
}

async function withdraw(room, card) {
  await send(room.helper, profile, "DELETE");
  await stale(room, card);
  await send(room.seeker, profile, "DELETE");
  await locked(room);
}

export async function runDiscovery(alice, bob, { register, step, withNotices = false }) {
  const actors = await section("推荐虚构账号", () => people(register));
  const start = await section("独立建场与组队", () => openRoom(actors, alice, bob));
  const room = await section("发布前两入口", () => prepare(start));
  step("U11 未发布、只有快填时不能找人，仍能组队，草稿不能成为候选人");
  await section("公开与私密理由", () => privateReason(room));
  await section("本队缺口", () => gaps(room));
  const current = await section("切换时段", () => changePhase(room));
  step("U12 互补和单向理由可核对，兴趣与队伍缺口词不重合也有同场成员，换场换段后旧推荐失效");
  await section("移出与重新批准", () => reenter(current));
  await section("免打扰和个人上限", () => limits(current));
  await section("介绍追溯与积压", () => connections(current, withNotices));
  step("B26 起草不可用仍能手写，申请可暂放、补一句和撤回，单次同意后双方只见好友渠道");
  step("B27 核对来源和免打扰，5 条和 19 条仍展示，20 条暂停推荐，处理后恢复");
  await section("授权关闭和恢复", () => renew(current));
  const updated = await section("停止和重填需要", () => replaceNeed(current));
  const latest = await section("跳过和已认识", () => react(updated));
  step("B24 跳过只影响当前方向，已认识不再重复出现");
  await section("撤回后的权限", () => withdraw(updated, latest));
  step("B29 移出重入、撤回后旧推荐失效，本人两个找人入口重新上锁");
}

export async function verifyDiscovery(alice, bob) {
  const { register, step } = await import("./http.mjs");
  await runDiscovery(alice, bob, { register, step, withNotices: true });
}
