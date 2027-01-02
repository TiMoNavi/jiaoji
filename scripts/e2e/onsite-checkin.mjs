import { randomUUID } from "node:crypto";
import { send } from "./registration-client.mjs";
import { act, create, edit, verify, view } from "./onsite-client.mjs";

function session(track, title, now) {
  return {
    id: randomUUID(),
    starts_at: new Date(now - 60_000).toISOString(),
    ends_at: new Date(now + 3600_000).toISOString(),
    title,
    track,
    location: track,
    speaker: "纸桥讲师",
    description: "互动体验",
  };
}

async function venues(room) {
  const now = Date.now();
  const items = [session("东厅", "承重实验", now), session("西厅", "剪纸课", now)];
  const schedule = await create(room, "schedule", { config: { items } });
  const checkin = (item) =>
    create(room, "checkin", {
      links: { sessions: schedule.id },
      config: { item_id: item.id },
    });
  for (const item of items) {
    await act(room.leader, schedule, "favorite", { item_id: item.id, on: true });
  }
  const { favorites, conflicts } = await view(room.leader, schedule);
  verify(
    items.every(({ id }) => favorites.includes(id) && conflicts.includes(id)),
    "并场收藏缺少冲突提示",
  );
  verify((await view(room.first, schedule)).favorites.length === 0, "别人看到了我的收藏");
  return { schedule, east: await checkin(items[0]), west: await checkin(items[1]) };
}

async function code(staff, place) {
  const result = await send(staff, place.path + "/code");
  verify(result.token && result.refresh_in > 0, "未能取得可用签到码");
  return { token: result.token };
}

async function scanTwice({ staff, leader }, { east, west }) {
  await send(leader, east.path + "/code", "GET", 403);
  const scan = await code(staff, east);
  await act(leader, west, "scan", scan, 422);
  const request = randomUUID();
  const single = await act(leader, east, "scan", scan, 200, request);
  const replay = await act(leader, east, "scan", scan, 200, request);
  const repeat = await act(leader, east, "scan", scan);
  verify(
    single.source === "scan" && single.checked_in_at && !("present" in single),
    "本人扫码结果或名单权限不符",
  );
  verify(
    [replay, repeat].every((r) => r.checked_in_at === single.checked_in_at),
    "重复扫码改变了首次签到时间",
  );
  const { present } = await view(staff, east);
  verify(
    present.length === 1 && present[0].user_id === leader.id && present[0].source === "scan",
    "东厅扫码记录不唯一",
  );
  verify(!(await view(leader, west)).checked_in_at, "东厅扫码影响西厅");
}

async function rescan({ staff, second, admin }, { schedule, west }, advance) {
  const old = await code(staff, west);
  await edit(admin, schedule, { open: false });
  await send(staff, west.path + "/code", "GET", 409);
  await act(second, west, "scan", old, 409);
  await edit(admin, schedule, { open: true });
  await act(second, west, "scan", old, 422);
  // 离线推进时钟，线上靠停用再开启验证旧码作废，无需等待四个时间窗。
  if (advance) {
    const aging = await code(staff, west);
    advance(120_000);
    await act(second, west, "scan", aging, 422);
  }
  const fresh = await act(second, west, "scan", await code(staff, west));
  verify(fresh.checked_in_at && fresh.source === "scan", "未能用新码完成签到");
}

export async function verifyAttendance(room, advance) {
  const arrival = await venues(room);
  const { staff, leader, first } = room;
  const mark = { user_id: first.id, present: true };
  await scanTwice(room, arrival);
  await act(leader, arrival.west, "mark", mark, 403);
  await act(staff, arrival.west, "mark", mark);
  verify((await view(first, arrival.west)).source === "staff", "人工补签未标明来源");
  verify(!(await view(first, arrival.east)).checked_in_at, "西厅补签影响东厅");
  await rescan(room, arrival, advance);
  return arrival;
}

export async function verifyClosure(room, { east }) {
  const scan = await code(room.admin, east);
  await send(room.host, room.path + "/end", "POST");
  await act(room.second, east, "scan", scan, 409);
  await send(room.admin, east.path + "/code", "GET", 409);
}
