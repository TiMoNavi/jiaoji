import { randomUUID } from "node:crypto";
import type { ActivityView } from "@jiaoji/schema";
import type { Db } from "@jiaoji/db";
import { createActivityApi } from "../../src/public";
import { participantRoom } from "./participant-room";
import { admin, guest, owner } from "./conference";
import { bridgeTasks, prizes } from "./paper-bridge";
import { at, cardRoom, submitted, task } from "./activity-cards";

export const opens_at = "2037-03-20T09:00:01+08:00";
export const opening = Date.parse(opens_at);
export const closes_at = new Date(opening + 1000).toISOString();
export const conflict = { code: "conflict" };
export const taskConfig = { tasks: Object.values(bridgeTasks), closes_at };
export const lotteryConfig = { prizes, min_tasks: 1 };

export function gathering(db: Db) {
  const scene = participantRoom(db);
  const { service, act, id } = scene;
  const add = (kind: ActivityView["kind"], config: unknown, links?: Record<string, string>) =>
    service.create(owner, id, { kind, config, links });
  const delay = (row: ActivityView) =>
    service.update(owner, id, row.id, {
      version: row.version,
      config: { ...row.config, opens_at },
    });
  const draw = (row: ActivityView, request?: string) =>
    act(admin, row.id, "draw", { prize_id: prizes[0]!.id }, request);
  const mark = (row: ActivityView, by = admin, done = true, request?: string) =>
    act(by, row.id, "mark", { task_id: bridgeTasks.manual.id, user_id: guest, done }, request);
  const complete = (row: ActivityView, request?: string) =>
    act(guest, row.id, "complete", { task_id: bridgeTasks.self.id }, request);
  async function code(row: ActivityView) {
    const data = await scene.view(admin, row.id);
    if (!("done" in data)) throw Error("缺少任务进度");
    return data.codes?.[bridgeTasks.code.id];
  }
  return { ...scene, add, delay, draw, markTask: mark, complete, taskCode: code };
}

export async function delayedCards(db: Db) {
  const room = cardRoom(db);
  const { board } = await submitted(room);
  const tasks = await room.add("tasks", { tasks: [task("code")], closes_at: null });
  const checkin = await room.add("checkin");
  await room.act(room.host, checkin.id, "mark", { user_id: room.leader, present: true });
  const contest = await room.add("contest", undefined, { entries: board.id });
  const before = await room.reader.cards(room.viewer());
  const next = at(room, 1);
  for (const row of [tasks, board, checkin]) {
    await room.configure(row.id, row.version, { ...row.config, opens_at: next });
  }
  const api = createActivityApi(
    db,
    room.signups,
    room.service.report,
    { gates: room.gateLookup },
    { publishedUserIds: room.publishedUserIds },
    () => new Date(room.now),
  );
  const begin = () => room.now.setTime(Date.parse(next));
  const ask = (name: string) =>
    room.tools
      .find((tool) => tool.definition.name === name)!
      .run(
        { userId: room.reporter, conversationId: randomUUID(), turn: 1 },
        {},
        { emitUi: async () => randomUUID() },
      );
  return { ...room, tasks, board, checkin, contest, before, api, begin, ask };
}
