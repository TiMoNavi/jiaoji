/** B06 账号跨场复用，每个权限都在本场重新确认。 */
import { randomUUID } from "node:crypto";
import { changeMember, check, join, member, send } from "./registration-client.mjs";
import { submittedPath } from "./registration-forms.mjs";

const activities = (event) => event.path + "/activities";
function assign(event, manager, target, duties, status = 204) {
  return send(manager, event.path + "/members/" + target.id + "/duties", "PUT", status, { duties });
}

function create(event, admin, kind, links = {}) {
  return send(admin, activities(event), "POST", 201, { kind, links });
}

function act(person, path, action, input, status = 200) {
  return send(person, path + "/actions", "POST", status, {
    action,
    input,
    request_id: randomUUID(),
  });
}

async function delegate(event, admin, staff, guest) {
  await assign(event, admin, admin, ["admin"], 404);
  await assign(event, event.host, admin, ["admin"]);
  await member(event, admin, "active", ["admin"]);
  await assign(event, admin, staff, ["admin"], 403);
  await assign(event, admin, admin, [], 403);
  await send(admin, event.path + "/end", "POST", 403);
  await send(admin, event.path + "/duplicate?request_id=" + randomUUID(), "POST", 403);
  await send(admin, event.path, "DELETE", 403);
  await assign(event, admin, staff, ["staff"]);
  await assign(event, admin, guest, ["guest"]);
  await member(event, staff, "active", ["staff"]);
  await member(event, guest, "active", ["guest"]);
}

export async function answerAccess(event, admin, staff, guest) {
  const path = submittedPath(event);
  const { items } = await send(admin, path);
  const expected = [admin, staff, guest];
  check(
    items.length === expected.length &&
      expected.every((actor) =>
        items.some((row) => row.user_id === actor.id && row.answers.length === 3),
      ),
    "管理员看到的本场正式答卷不完整",
  );
  const single = path + "?user_id=" + guest.id;
  const selected = await send(admin, single);
  check(
    selected.items.length === 1 && selected.items[0].user_id === guest.id,
    "管理者筛选单人答卷失败",
  );
  await send(staff, path, "GET", 403);
  await send(staff, single, "GET", 403);
  await send(guest, path, "GET", 403);
}

async function checkIn(event, admin, staff, guest) {
  const activity = await create(event, admin, "checkin");
  const path = activities(event) + "/" + activity.id;
  await send(staff, event.path, "GET", 404);
  await send(staff, path + "/code");
  await send(guest, path + "/code", "GET", 403);
  const result = await act(staff, path, "mark", { user_id: guest.id, present: true });
  check(
    result.data.present.some((row) => row.user_id === guest.id),
    "工作人员补签未生效",
  );
}

async function appoint(event, admin, author, judge) {
  const base = activities(event) + "/";
  const board = await create(event, admin, "board");
  await act(author, base + board.id, "submit", { title: "折页书", summary: "", url: "" });
  const target = await create(event, admin, "contest", { entries: board.id });
  const other = await create(event, admin, "contest", { entries: board.id });
  await assign(event, admin, judge, ["guest", "judge"]);
  await member(event, judge, "active", ["guest", "judge"]);
  // 两场都留一位仍在场的评委，确保 403 来自本次任命，而非未配置的比赛。
  const appointTo = (contest, judges) =>
    send(admin, base + contest.id, "PATCH", 200, {
      version: contest.version,
      config: { ...contest.config, judges },
    });
  await appointTo(other, [admin.id]);
  const assigned = await appointTo(target, [admin.id, judge.id]);
  const entry = assigned.data.entries[0];
  const criterion = assigned.config.criteria[0];
  check(entry?.id && criterion?.id, "比赛没有关联项目或评分项");
  const score = { entry_id: entry.id, scores: { [criterion.id]: 8 } };
  await act(judge, base + other.id, "score", score, 403);
  await act(judge, base + target.id, "score", score);
  return { path: base + target.id, score };
}

export async function reenter(event, person, { path, score }) {
  await changeMember(event, person, "remove");
  await member(event, person, "removed");
  await join(event, person, 403);
  await send(person, event.path + "/roster/form/mine", "GET", 403, undefined, event.code);
  await changeMember(event, person, "approve");
  await member(event, person, "active");
  await act(person, path, "score", score, 403);
}

export async function verifyDuties(event, { email: admin, phone: staff, member: participant }) {
  await delegate(event, admin, staff, participant);
  await answerAccess(event, admin, staff, participant);
  await checkIn(event, admin, staff, participant);
  const contest = await appoint(event, admin, staff, participant);
  await reenter(event, participant, contest);
}
