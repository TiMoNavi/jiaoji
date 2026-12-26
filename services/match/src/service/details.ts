import { clip } from "./text";
import type { MatchRuntime } from "./runtime";
import type { PersonBrief, PersonDetail } from "@jiaoji/schema";
import { briefOf, eventOf } from "./scope";
import { sessionKey } from "./sessions";
import { MatchError, runBrief } from "./results";
import { redactForModel } from "../safety";
import type { Owner } from "./types";

/** 某人的详情：TA 自己写的、对读者可见的事实；有这次找人的结果时附上逐条对照 */
export async function getPerson(
  runtime: MatchRuntime,
  viewer: { userId: string; conversationId?: string },
  id: string,
): Promise<PersonDetail> {
  const { data, sessions } = runtime;

  const eventId = await eventOf(runtime, viewer);
  const card = await data.card(eventId, viewer.userId, id);
  const state = viewer.conversationId ? await sessions.get(sessionKey(viewer)) : undefined;
  const brief = card
    ? await briefOf(runtime, eventId, viewer.userId, id, runBrief(state, id), "full")
    : null;
  if (!card || !brief) throw new MatchError("找不到这个人，或你没有权限查看");
  const rec = state?.runs.flatMap((r) => r.people.filter((p) => p.id === id))[0];
  const { page, ...summary } = brief;
  return {
    brief: summary,
    ...(page ? { page } : {}),
    facts: card.facts.slice(0, 60).map((f) => ({
      id: f.id.slice(0, 40),
      role: f.role,
      block: f.block.slice(0, 40),
      text: clip(redactForModel(f.text), 600),
    })),
    ...(rec && rec.coverage.length > 0
      ? {
          coverage: rec.coverage.map((c) => ({
            text: clip(c.text, 80),
            importance: c.importance,
            level: c.level,
            ...(c.quote ? { quote: clip(c.quote, 200) } : {}),
          })),
        }
      : {}),
  };
}

/** 一批简卡：展示给用户；理由取这次对话里最近一次推荐 */
export async function cards(
  runtime: MatchRuntime,
  owner: Owner,
  ids: string[],
): Promise<PersonBrief[]> {
  const { sessions } = runtime;

  const eventId = await eventOf(runtime, owner);
  const state = await sessions.get(sessionKey(owner));
  const briefs = await Promise.all(
    [...new Set(ids)].map((id) => briefOf(runtime, eventId, owner.userId, id, runBrief(state, id))),
  );
  const ok = briefs.filter((b): b is PersonBrief => b !== null);
  if (ok.length === 0) throw new MatchError("找不到这些人，或你没有权限查看");
  state.seen = [...new Set([...state.seen, ...ok.map((b) => b.id)])].slice(-60);
  await sessions.set(sessionKey(owner), state);
  return ok;
}
