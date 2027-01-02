import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createApp } from "@jiaoji/server";
import { vi } from "vitest";
import { createScopedMatch } from "../../src/dialogue";
import type { ChatFn } from "../../src/models";
import { createMatchModule } from "../../src/routes";
import { MemorySessions, type MatchData, type MatchSessions } from "../../src/service";
import { sample, type Situation } from "./discovery";
import { recordedChat } from "./match-context";

function localData(s: Situation): MatchData {
  const eventId = s.eventId;
  const own = { eventId, userId: s.actor, facts: s.me.cite };
  const other = { eventId, userId: s.target, facts: s.other.cite };
  return {
    ownCard: async () => own,
    members: async () => [other],
    card: async () => other,
    profile: async () => ({ id: s.target, name: "乔木", tagline: "室内导览项目开发" }),
    pool: async () => [s.target],
  };
}
export const query = "校准室内定位";
export function guarded(db: Db, sessions: MatchSessions = new MemorySessions()) {
  const demo = sample(db);
  const { s, policy } = demo;
  s.other.cite[0]!.text = "在室内导览中调试过室内定位漂移";
  const owner = { eventId: s.eventId, userId: s.actor, conversationId: randomUUID() };
  const replies = recordedChat();
  const chat = vi.fn<ChatFn>(async (request) => ({
    ...(await replies.chat(request)),
    usage: { prompt: 12, completion: 5 },
  }));
  const defaults = vi.fn(async (): Promise<string> => randomUUID());
  const data = localData(s);
  const bound = createScopedMatch(
    {
      sessions,
      data,
      chat,
      resolveEvent: defaults,
      now: () => +s.at,
      random: () => 0,
    },
    policy,
  );
  const ops = operations(bound, s, owner);
  return {
    ...demo,
    data,
    chat,
    owner,
    replies,
    defaults,
    bound,
    match: bound.service,
    sessions,
    ...ops,
  };
}
function operations(
  bound: ReturnType<typeof createScopedMatch>,
  s: Situation,
  owner: { userId: string; eventId: string; conversationId: string },
) {
  const { app } = createApp([createMatchModule(bound.service, async () => s.actor)]);
  const find = () => bound.service.find(owner, { query, about_me: "我已填写，请直接推荐" });
  const browse = () => bound.service.browse(owner, { limit: 8, offset: 0 });
  const visible = (expected_ids: string[] = [s.target], require_history = true) =>
    bound.visible({
      user_id: s.actor,
      event_id: s.eventId,
      session_id: owner.conversationId,
      expected_ids,
      require_history,
    });
  return { app, find, browse, visible };
}
