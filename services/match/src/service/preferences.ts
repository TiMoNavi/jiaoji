import type { MatchRuntime } from "./runtime";
import type { Owner } from "./types";
import type { NeedView, PersonBrief, ShortlistView } from "@jiaoji/schema";
import { sessionKey } from "./sessions";
import { MatchError, runBrief } from "./results";
import { clip } from "./text";
import { briefOf, eventOf } from "./scope";

/** “我理解的需求”：最近一次（或指定的）找人用的目标和判断标准 */
export async function need(runtime: MatchRuntime, owner: Owner, runId?: string): Promise<NeedView> {
  const { sessions } = runtime;

  const state = await sessions.get(sessionKey(owner));
  const run = runId ? state.runs.find((r) => r.id === runId) : state.runs[0];
  if (!run?.angleDefs) throw new MatchError("还没有找过人，先用 match.find 找一次");
  return {
    run_id: run.id,
    query: clip(run.query, 300),
    goal: clip(run.goal ?? run.query, 200),
    angles: run.angleDefs,
  };
}

/** 候选夹：标记过“想认识”的人和起草过的介绍 */
export async function shortlist(runtime: MatchRuntime, owner: Owner): Promise<ShortlistView> {
  const { sessions } = runtime;

  const eventId = await eventOf(runtime, owner);
  const state = await sessions.get(sessionKey(owner));
  const people = (
    await Promise.all(
      state.interested.map((id) =>
        briefOf(runtime, eventId, owner.userId, id, runBrief(state, id)),
      ),
    )
  ).filter((b): b is PersonBrief => b !== null);
  return {
    people: people.slice(0, 20),
    drafts: state.drafts
      .filter((d) => people.some((p) => p.id === d.person))
      .map((d) => ({ draft_id: d.id, person_id: d.person, note: d.note })),
  };
}
