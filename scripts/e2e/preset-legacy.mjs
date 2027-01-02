import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { act, create, edit, view } from "./onsite-client.mjs";
import { changeMember, check, join, send } from "./registration-client.mjs";

async function formerCasualBoards(room) {
  const checkin = await create(room, "checkin");
  const tasks = await create(room, "tasks");
  const links = { attendees: checkin.id, completions: tasks.id };
  const lottery = await create(room, "lottery", { links });
  const { activities, issues } = await send(room.host, room.path + "/setup");
  const draw = activities.find((item) => item.id === lottery.id);
  check(activities.length === 3 && isDeepStrictEqual(draw.links, links), "旧抽奖接错打卡或签到");
  const gaps = issues.map((row) => row.kind + "." + row.field).sort();
  check(isDeepStrictEqual(gaps, ["lottery.prizes", "tasks.tasks"]), "遗漏任务或奖品准备提示");
  return { checkin, tasks, lottery };
}

async function complete({ host, path }, guest, { checkin, tasks, lottery }) {
  const task = { id: randomUUID(), title: "河畔打卡", description: "观鸟", verify: "self" };
  const prize = { id: randomUUID(), name: "纸风筝", count: 1 };
  async function onlyCheckin() {
    const { items } = await send(guest, path + "/activities");
    check(items.length === 1 && items[0].id === checkin.id, "未补完整的抽奖或打卡已向参加者开放");
  }
  await onlyCheckin();
  await edit(host, lottery, { config: { min_tasks: 1, prizes: [prize] } });
  await onlyCheckin();
  await edit(host, tasks, { config: { tasks: [task], closes_at: null } });
  await act(host, checkin, "mark", { user_id: guest.id, present: true });
  check(!(await view(guest, lottery)).eligible, "未完成打卡就能抽奖");
  await act(guest, tasks, "complete", { task_id: task.id });
}

async function addWalkStep({ host, path }) {
  const route = path + "/phases";
  const { revision, time_zone, template_id, phases } = await send(host, route);
  const extra = { ...phases[0], id: "walk", label: "结伴徒步" };
  await send(host, route, "PUT", 200, {
    revision,
    time_zone,
    template_id,
    phases: [...phases, extra],
  });
}

async function advance({ host, path }) {
  const before = await send(host, path + "/phases");
  check(before.current_phase !== "walk", "手动步骤没有从第一步开始");
  const manual = await send(host, path + "/phases/switch", "POST", 200, {
    revision: before.revision,
    phase_id: "walk",
  });
  check(manual.current_phase === "walk", "原休闲局未能手动推进");
  return manual;
}

async function verifyCasual(host, guest) {
  const { id } = await send(host, "/api/events", "POST", 201, {
    kind: "casual",
    title: "纸桥游园会重聚",
    location: "林间小屋",
    untimed: true,
    join_policy: "approval",
  });
  const path = "/api/events/" + id;
  const room = { id, host, path, admin: host };
  const boards = await formerCasualBoards(room);
  await addWalkStep(room);
  const live = await send(host, path + "/publish", "POST");
  await join(live, guest, "pending");
  await changeMember(room, guest, "approve");
  const manual = await advance(room);
  await complete(room, guest, boards);
  const saved = await send(host, path + "/setup");
  const updated = await send(host, path, "PATCH", 200, { capacity: 15 });
  check(
    updated.template_id === "casual" &&
      updated.info.untimed &&
      updated.code === live.code &&
      updated.join_policy === "approval" &&
      updated.member_count === 1,
    "原休闲局的报名或邀请码被重置",
  );
  const plan = await send(host, path + "/phases");
  check(
    plan.current_phase === manual.current_phase && isDeepStrictEqual(plan.phases, manual.phases),
    "改人数后丢失手动安排",
  );
  const current = await send(host, path + "/setup");
  check(
    !current.issues.length && isDeepStrictEqual(current.activities, saved.activities),
    "改人数后丢失旧板块或连接",
  );
  check((await view(guest, boards.lottery)).eligible, "原签到及打卡不再满足抽奖资格");
}

async function verifyOpenAdmission(host, guest) {
  const { id } = await send(host, "/api/events", "POST", 201, {
    kind: "academic",
    title: "星桥研讨会",
    location: "蓝厅",
    description: "虚构的纸桥实验",
    starts_at: new Date(Date.now() + 3_600_000).toISOString(),
    ends_at: new Date(Date.now() + 7_200_000).toISOString(),
    join_policy: "open",
  });
  const path = "/api/events/" + id;
  const live = await send(host, path + "/publish", "POST");
  await join(live, guest, "active");
  const edit = await send(host, path, "PATCH", 200, { subtitle: "第二次研讨" });
  const invitation = await send(guest, "/api/invites/" + live.code);
  check(
    edit.template_id === "academic" &&
      edit.code === live.code &&
      edit.join_policy === "open" &&
      edit.member_count === 1 &&
      invitation.join_policy === "open" &&
      invitation.info.subtitle === "第二次研讨",
    "改资料后原学术场的直接报名或邀请发生改变",
  );
}

// 用旧客户端的请求格式复现场次。与旧库迁移分开，验证改资料不会按新默认值重置原设置。
export async function verifyLegacyActivities(host, guest) {
  await verifyOpenAdmission(host, guest);
  await verifyCasual(host, guest);
}
