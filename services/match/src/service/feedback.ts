import type { MatchRuntime } from "./runtime";
import type { Owner } from "./types";
import { sessionKey } from "./sessions";
import { MatchError, runBrief } from "./results";
import { briefOf, eventOf } from "./scope";

export async function feedback(
  runtime: MatchRuntime,
  owner: Owner,
  args: { run_id: string; kind: string; ids?: string[] },
) {
  const { sessions } = runtime;

  const state = await sessions.get(sessionKey(owner));
  const run = state.runs.find((r) => r.id === args.run_id);
  if (!run) throw new MatchError("找不到这次找人的记录");
  const targets = args.ids?.length ? [...new Set(args.ids)] : run.people.map((p) => p.id);
  if (targets.some((id) => !run.people.some((person) => person.id === id)))
    throw new MatchError("只能反馈本次推荐的人");
  await runtime.options.delivery?.react(run, targets, args.kind);
  const add = (list: string[]) => [...new Set([...list, ...targets])];
  if (args.kind === "known") state.known = add(state.known);
  else if (args.kind === "interested") state.interested = add(state.interested);
  else {
    state.skipped = add(state.skipped);
    if (args.kind === "too_shallow")
      state.hints = [...state.hints, "太浅了，想要更具体、做得更深的人"];
    if (args.kind === "wrong_direction") state.hints = [...state.hints, "方向不对，换个角度找"];
  }
  await sessions.set(sessionKey(owner), state);
  return { ok: true };
}

/** 主对话只能打开本次推荐的申请窗。理由由本人在窗口里单独起草、修改和发送。 */
export async function introduce(runtime: MatchRuntime, owner: Owner, args: { id: string }) {
  const eventId = await eventOf(runtime, owner);
  const state = await runtime.sessions.get(sessionKey(owner));
  const fields = runBrief(state, args.id);
  if (!fields.recommendation_id || !state.seen.includes(args.id))
    throw new MatchError("请从本次对话已推荐的成员里选择");
  const brief = await briefOf(runtime, eventId, owner.userId, args.id, fields);
  if (!brief) throw new MatchError("找不到这个人，或你没有权限查看");
  return brief;
}
