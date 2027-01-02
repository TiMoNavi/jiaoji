import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { ActivityView } from "@jiaoji/schema";
import { admin, conference, endsAt, guest, owner } from "./conference";
import { project } from "./project-samples";
import { recruitment } from "./team-room";

export const limits = ["活动结束", "板块截止", "手动关闭"] as const;
export type Limit = (typeof limits)[number];

export function participantRoom(db: Db) {
  const scene = conference(db);
  const { service, act, id, time } = scene;
  async function stop(board: ActivityView, limit: Limit) {
    if (limit === "活动结束") {
      time.millis = endsAt;
      return;
    }
    const config = { ...board.config, closes_at: new Date(time.millis).toISOString() };
    await service.update(owner, id, board.id, {
      version: board.version,
      ...(limit === "手动关闭" ? { open: false } : { config }),
    });
  }
  async function team() {
    const row = await service.create(owner, id, { kind: "team" });
    async function create(user: string, request?: string) {
      const result = await act(user, row.id, "create", recruitment, request);
      if (result.kind !== "team") throw Error("缺少组队板块");
      return result.data.my_team_id!;
    }
    const apply = (user: string, team_id: string) =>
      act(user, row.id, "apply", { team_id, note: "可画路线图" });
    const manage = (action: string, input: unknown) => act(admin, row.id, action, input);
    return { row, create, apply, manage };
  }
  return { ...scene, stop, team };
}

export async function exhibition(db: Db) {
  const scene = participantRoom(db);
  const { id, service, act } = scene;
  const board = await service.create(owner, id, { kind: "board" });
  const result = await act(guest, board.id, "submit", project);
  if (result.kind !== "board") throw Error("缺少作品");
  const entry_id = result.data.entries[0]!.id;
  const item = randomUUID();
  const contest = await service.create(owner, id, {
    kind: "contest",
    links: { entries: board.id },
    config: {
      tracks: [],
      criteria: [{ id: item, name: "创意", max: 10 }],
      judges: [admin],
      audience_votes: 1,
      closes_at: null,
    },
  });
  const vote = (on: boolean, request?: string) =>
    act(admin, contest.id, "vote", { entry_id, on }, request);
  const score = () => act(admin, contest.id, "score", { entry_id, scores: { [item]: 7 } });
  return { ...scene, board, contest, entry_id, vote, score };
}
