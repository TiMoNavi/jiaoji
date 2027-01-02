import { randomUUID } from "node:crypto";
import { changeMember, check, join, member, send } from "./registration-client.mjs";
import { act, edit } from "./onsite-client.mjs";

function checkActionTargets(page, hidden) {
  const actions = [page.main.button, ...page.main.steps];
  for (const board of hidden) {
    check(!JSON.stringify(page).includes(board.id), "主页带出了未配好的板块编号");
    const slots = page.slots.filter((slot) => slot.kind === board.kind);
    check(!page.secondary?.includes(board.kind), "更多列表仍显示未配好的入口");
    check(
      slots.every(
        (slot) => slot.status === "closed" && !slot.instance_id && !slot.activity && !slot.focus,
      ),
      "主页仍显示未配好的入口",
    );
    check(!actions.some((action) => action.target === board.kind), "主页引导到了未配好的板块");
  }
}

export async function visibleToMember(room, visible) {
  const { guest, path, boards } = room;
  const { items } = await send(guest, path + "/activities");
  const page = await send(guest, path + "/home");
  check(!page.issues.length && !page.ended, "参加者首页未能完整加载");
  check(items.length === visible.length, "参加者接口板块数量不符");
  for (const board of visible) {
    const slot = page.slots.find((item) => item.instance_id === board.id);
    check(
      items.some((item) => item.id === board.id && item.kind === board.kind),
      "配置完成后参加者接口缺少板块",
    );
    check(
      slot?.kind === board.kind &&
        slot.activity?.activity_id === board.id &&
        slot.activity.kind === board.kind &&
        ["available", "upcoming", "completed", "readonly", "blocked"].includes(slot.status),
      "配置完成后主页没有入口",
    );
  }
  const hidden = boards.filter((board) => !visible.includes(board));
  checkActionTargets(page, hidden);
  const plan = await send(guest, path + "/phases");
  const guides = plan.phases.map((phase) => phase.guide);
  for (const board of hidden) {
    check(!JSON.stringify(guides).includes(board.id), "时段表带出了未配好的实例");
    check(!JSON.stringify(guides).includes('"' + board.kind + '"'), "时段表仍指向未配好的板块");
  }
  return page;
}

function readSchedule({ query, guest }, { ref, event_id, purpose, revision }) {
  return query("call", {
    ref,
    purpose,
    event_id,
    selected_event: true,
    revision,
    owner: { userId: guest.id, eventId: event_id, conversationId: randomUUID(), turn: 1 },
    namespace: "activity",
    name: "activity_schedule",
    input: {},
  });
}

// 复用对话服务本身的授权和只读工具。这里不启动会话也不发模型请求。
export async function assistantSchedule(room, expectedTitle) {
  const { host, guest, event, query } = room;
  const event_id = event.id;
  const { capabilities } = await send(host, "/api/assistants/events/" + event_id);
  const available = capabilities.find((row) => row.name === "activity.schedule")?.available;
  check(available === Boolean(expectedTitle), "助手管理页的日程权限与配置状态不符");
  const purpose = "activity";
  const { assistant } = await query("resolve", {
    event_id,
    user_id: guest.id,
    preset: "people",
    purpose,
  });
  check(
    assistant.enabled &&
      assistant.purpose === purpose &&
      assistant.event_id === event_id &&
      assistant.selected_event &&
      assistant.revision,
    "未核实参加者在本场的助手权限",
  );
  check(assistant.tools.includes("activity.schedule") === available, "助手日程工具授权不符");
  const result = await readSchedule(room, assistant);
  if (!available) {
    check(
      result.denied && result.output === null && !result.directives.length,
      "缺少环节时助手仍能读取日程",
    );
    return;
  }
  const items = result.output?.value?.items;
  check(
    result.denied === null && items?.length === 1 && items[0].title === expectedTitle,
    "助手未能读到本场刚补上的日程",
  );
}

async function addTime(room, live) {
  const { host, guest, path } = room;
  const now = Date.now();
  const times = {
    time_pending: false,
    starts_at: new Date(now + 3_600_000).toISOString(),
    ends_at: new Date(now + 7_200_000).toISOString(),
    location: "白帆一厅",
  };
  const before = await send(host, path + "/phases");
  const current = await send(host, path, "PATCH", 200, times);
  const page = await send(guest, path + "/home");
  const plan = await send(guest, path + "/phases");
  check(current.code === live.code && current.member_count === 1, "定时间后丢失原报名或邀请");
  check(
    page.poster.starts_at === times.starts_at &&
      page.poster.location === times.location &&
      !page.poster.time_pending,
    "参加者首页未显示新时间和地点",
  );
  check(
    plan.current_phase === before.current_phase && plan.next_at === times.starts_at,
    "定在将来的活动不应立即开始",
  );
  return {
    id: randomUUID(),
    title: "河岸观测",
    track: "清风厅",
    location: times.location,
    starts_at: times.starts_at,
    ends_at: times.ends_at,
    speaker: "",
    description: "",
  };
}

async function checkSchedule(room, live) {
  const { host, guest, boards, path } = room;
  const schedule = boards.find((item) => item.kind === "schedule");
  const scan = boards.find((item) => item.kind === "checkin");
  const page = await visibleToMember(room, []);
  check(page.poster.time_pending && !page.poster.starts_at, "时间待定未同步至参加者首页");
  const item = await addTime(room, live);
  await visibleToMember(room, []);
  await assistantSchedule(room);
  await act(guest, schedule, "favorite", { item_id: item.id, on: true }, 409);
  await send(host, scan.path + "/code", "GET", 409);
  await edit(host, schedule, { config: { items: [item] } });
  await visibleToMember(room, [schedule]);
  await assistantSchedule(room, item.title);
  await act(guest, schedule, "favorite", { item_id: item.id, on: true });
  await edit(host, scan, { config: { item_id: item.id } });
  await visibleToMember(room, [schedule, scan]);
  check(!(await send(host, path + "/setup")).issues.length, "已补好的板块仍要求准备");
  await edit(host, schedule, { open: false });
  await assistantSchedule(room);
  await edit(host, schedule, { open: true });
  await visibleToMember(room, [schedule, scan]);
}

export async function verifySchedule(studio, live, guest, query) {
  const { host, path } = studio;
  const room = { ...studio, id: live.id, guest, query };
  await join(live, guest, "pending");
  await member(room, guest, "pending");
  await changeMember(room, guest, "approve");
  await member(room, guest, "active");
  const root = path + "/activities";
  const { items } = await send(host, root);
  const boards = items.map((row) => ({ ...row, root, path: root + "/" + row.id }));
  await checkSchedule({ ...room, boards }, live);
}
