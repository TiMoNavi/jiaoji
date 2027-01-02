import { randomUUID } from "node:crypto";
import { act, create, verify, view } from "./onsite-client.mjs";

async function workshop(room) {
  const task = (title, verify) => ({ id: randomUUID(), title, description: "纸桥体验", verify });
  const tasks = [task("交草图", "self"), task("到展台", "code"), task("承重试验", "organizer")];
  const board = await create(room, "tasks", { config: { tasks, closes_at: null } });
  const [self, pass, checked] = tasks.map((item) => item.id);
  const { codes } = await view(room.staff, board);
  verify(codes?.[pass], "现场人员未能读取任务口令");
  const audience = await view(room.leader, board);
  verify(!("codes" in audience || "progress" in audience), "普通成员能读取口令或他人打卡");
  await act(room.leader, board, "complete", { task_id: pass, code: "?" }, 422);
  await act(room.leader, board, "complete", { task_id: checked }, 403);
  await act(
    room.leader,
    board,
    "mark",
    { user_id: room.first.id, task_id: checked, done: true },
    403,
  );
  return { board, self, pass, checked, code: codes[pass] };
}

async function checkTasks({ staff }, person, { board, self, pass, checked, code }) {
  await act(person, board, "complete", { task_id: self });
  await act(person, board, "complete", { task_id: pass, code });
  await act(staff, board, "mark", { task_id: checked, user_id: person.id, done: true });
  const { done } = await view(person, board);
  verify(
    [self, pass, checked].every((id) => done[id]),
    "三种打卡没有全部记到本人名下",
  );
}

async function emptyPool({ leader, admin, staff, first }, board, prize) {
  const pool = await view(admin, board);
  verify(pool.remaining === 0 && pool.empty_reason?.trim(), "签到与任务没有取交集或空池无说明");
  for (const person of [first, leader]) {
    const mine = await view(person, board);
    verify(
      !mine.eligible && mine.eligibility_reasons.length && !("remaining" in mine),
      "本人缺少未达标原因或看到总人数",
    );
  }
  await act(staff, board, "draw", prize, 403);
  await act(admin, board, "draw", prize, 409);
}

async function draw(room, board, prize, person) {
  verify(
    (await view(person, board)).eligible && (await view(room.admin, board)).remaining === 1,
    "没有得到唯一达标者",
  );
  const request = randomUUID();
  const single = await act(room.admin, board, "draw", prize, 200, request);
  const replay = await act(room.admin, board, "draw", prize, 200, request);
  for (const { winners } of [single, replay]) {
    verify(
      winners.length === 1 &&
        winners[0].prize_id === prize.prize_id &&
        winners[0].user_id === person.id,
      "抽奖结果不唯一或人选不符",
    );
  }
}

export async function verifyPrizes(room, { east }) {
  const tasks = await workshop(room);
  const prizes = ["纸桥模型", "折纸手册"].map((name) => ({ id: randomUUID(), name, count: 1 }));
  const board = await create(room, "lottery", {
    links: { attendees: east.id, completions: tasks.board.id },
    config: { min_tasks: 3, prizes },
  });
  const prize = { prize_id: prizes[0].id };
  await checkTasks(room, room.first, tasks);
  await emptyPool(room, board, prize);
  await checkTasks(room, room.leader, tasks);
  await draw(room, board, prize, room.leader);
  await act(room.admin, board, "draw", { prize_id: prizes[1].id }, 409);
  const undone = await act(room.admin, board, "void", { user_id: room.leader.id });
  verify(!undone.winners.length && undone.remaining === 0, "作废后原中奖者又进了奖池");
  await act(room.staff, east, "mark", { user_id: room.first.id, present: true });
  await draw(room, board, prize, room.first);
}
