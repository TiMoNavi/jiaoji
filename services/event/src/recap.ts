import { isDeepStrictEqual } from "node:util";
import { eq, sql } from "drizzle-orm";
import { lockEvent, type Db } from "@jiaoji/db";
import { EventRecap, RecapFacts, type CreationDraft } from "@jiaoji/schema";
import { AppError, draftReference, type CreationChecks } from "@jiaoji/server";
import { events } from "./db";
import { notFound, requireManager } from "./service/access";
import { endedAt } from "./service/presentation";
import type { EventActivities, EventSignups } from "./service/types";

type Checks = Pick<CreationChecks, "beforeAttempt" | "afterAttempt" | "signal">;
export type RecapDrafter = (facts: RecapFacts, checks?: Checks) => Promise<EventRecap>;

function sentences(raw: RecapFacts) {
  const { sessions, attendees, projects } = RecapFacts.parse(raw);
  const facts: string[][] = [];
  if (sessions > 0)
    facts.push([
      "活动期间，日程上安排了 " + sessions + " 个环节。",
      "活动时段内共有 " + sessions + " 个环节。",
    ]);
  if (attendees === 0) facts.push(["当前可核实的签到人数为 0。", "目前没有可核实的签到记录。"]);
  else if (attendees !== null)
    facts.push(["本场有 " + attendees + " 人签到。", "这次共有 " + attendees + " 位朋友签到了。"]);
  if (projects > 0)
    facts.push([
      "作品墙上展出了 " + projects + " 件作品。",
      "大家在作品墙上展示了 " + projects + " 件作品。",
    ]);
  return {
    opening: ["本次活动已结束。", "这次活动告一段落了，一起来回顾一下吧。"],
    facts,
    closing: [
      attendees ? "谢谢每一位到场的朋友，期待下次见面！" : "谢谢大家的关注，期待下次见面！",
      "感谢大家的关注，我们下次再见！",
    ],
  };
}

/** 即使模型中断也只交付已核实的事实。权限、账号或素材变化须中止。 */
export async function draftRecap(
  facts: RecapFacts,
  select?: (lines: NonNullable<CreationChecks["verifiedFacts"]>) => Promise<CreationDraft>,
): Promise<EventRecap> {
  const lines = sentences(facts);
  const body = lines.facts.map((group) => group[0]).join("");
  const text = [lines.opening[0], body, lines.closing[0]].filter(Boolean).join("\n\n");
  if (!select || !(facts.attendees || facts.sessions || facts.projects) || !draftReference(text))
    return { text, source: "template" };
  try {
    const reply = await select(lines);
    return EventRecap.parse({ text: reply.fields[0]?.value, source: "ai" });
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== "upstream_failed") throw error;
    return { text, source: "template" };
  }
}

type Sources = {
  db: Db;
  signups: EventSignups;
  activities?: EventActivities;
  clock: () => Date;
  compose?: RecapDrafter;
};

/** 权限、结束时间和取材使用同一场次锁。调用模型时不占用数据库事务。 */
function snapshot(sources: Sources, user: string, id: string) {
  return sources.db.transaction(async (tx) => {
    await lockEvent(tx, id);
    await requireManager(sources.signups, user, id, "manage", tx);
    const [event] = await tx
      .select({
        status: events.status,
        title: sql<string>`${events.info}->>'title'`,
        template_id: events.templateId,
        starts_at: sql<string | null>`${events.info}->>'starts_at'`,
        ends_at: sql<string | null>`${events.info}->>'ends_at'`,
      })
      .from(events)
      .where(eq(events.id, id));
    if (!event) throw notFound();
    if (event.status !== "published" || !event.ends_at || !endedAt(event, sources.clock()))
      throw new AppError("conflict", "请在活动结束后再起草回顾，已取消的活动不能起草");
    const { template_id, starts_at, ends_at } = event;
    const facts = await sources.activities?.recapFacts?.(tx, {
      id,
      template_id,
      starts_at,
      ends_at,
    });
    return {
      event,
      facts: RecapFacts.parse(facts ?? { sessions: 0, attendees: null, projects: 0 }),
    };
  });
}

export function createRecap(sources: Sources) {
  return async (id: string, user: string, signedIn: () => Promise<string>, signal: AbortSignal) => {
    const initial = await snapshot(sources, user, id);
    const verify = async () => {
      signal.throwIfAborted();
      if (
        (await signedIn()) !== user ||
        !isDeepStrictEqual(initial, await snapshot(sources, user, id))
      )
        throw new AppError("conflict", "账号或活动内容变了，请刷新后重新起草");
    };
    const compose = sources.compose ?? ((facts) => draftRecap(facts));
    const result = await compose(initial.facts, {
      signal,
      beforeAttempt: async () => {
        await verify();
        return async () => {};
      },
      afterAttempt: verify,
    });
    if (result.source === "template") await verify();
    const title = initial.event.title;
    const heading = draftReference(title) ? "“" + title + "”回顾\n\n" : "";
    return EventRecap.parse({ ...result, text: heading + result.text });
  };
}
