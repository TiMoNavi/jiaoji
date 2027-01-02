import { isDeepStrictEqual } from "node:util";
import { eq, sql } from "drizzle-orm";
import { lockEvent, type Db } from "@jiaoji/db";
import { EventRecap, eventTemplate, RecapFacts } from "@jiaoji/schema";
import { AppError, draftReference, type CreationChecks } from "@jiaoji/server";
import { events } from "./db";
import { notFound, requireManager } from "./service/access";
import { endedAt } from "./service/presentation";
import type { EventActivities, EventSignups } from "./service/types";

type Checks = Pick<CreationChecks, "beforeAttempt" | "afterAttempt" | "signal">;
/** 写回顾能用的全部材料。名单、报名答案和联系方式都不在里面。 */
export type RecapInput = { title: string; about: string; type: string; facts: RecapFacts };
export type RecapDrafter = (input: RecapInput, checks?: Checks) => Promise<EventRecap>;
type Writer = (input: object) => Promise<unknown>;

/** AI 用不了时的底稿。只写核实过的事，主办方可以接着改。 */
export function plainRecap({ facts }: RecapInput) {
  const { attendees, projects, sessions, session_titles: titles = [] } = facts;
  const lines = [
    attendees
      ? "这次一共来了 " + attendees + " 位朋友，谢谢大家把时间留给这里。"
      : "谢谢大家来这一场。",
    titles.length
      ? "我们一起走完了" + titles.slice(0, 2).join("和") + "。"
      : sessions > 0 && "我们一起走完了 " + sessions + " 个环节。",
    projects > 0 && "作品墙上留下了 " + projects + " 件作品，没看够的可以再去逛逛。",
  ];
  return lines.filter(Boolean).join("");
}

const numerals = /\d+/gu;
// 人数和件数只许照抄阿拉伯数字，“一百人”“三十多件”这类写法没有出处可对。
const spelled =
  /(?:[二两三四五六七八九十百千]|[一二两三四五六七八九十百千]{2,})[多余来]?\s*(?:个?人|位|名|件)/u;
/** 只核对能准确判断的：长度、联系方式、数字有没有出处。写得好不好由主办方看。 */
function acceptable(text: string, input: RecapInput) {
  const { facts, title, about } = input;
  const known = [title, about, ...(facts.session_titles ?? []), facts.attendees, facts.projects];
  const allowed = new Set(known.join(" ").match(numerals) ?? []);
  return (
    Array.from(text).length <= 400 &&
    draftReference(text) &&
    !spelled.test(text) &&
    (text.match(numerals) ?? []).every((value) => allowed.has(value))
  );
}

/** 即使模型中断也给一份能用的底稿。权限、账号或素材变化须中止。 */
export async function draftRecap(input: RecapInput, write?: Writer): Promise<EventRecap> {
  const { facts, title, about, type } = input;
  const fallback = { text: plainRecap(input), source: "template" as const };
  if (!write || !(facts.attendees || facts.sessions || facts.projects)) return fallback;
  const { session_titles: sessions = [], attendees, projects } = facts;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const reply = await write({ title, about, type, sessions, attendees, projects });
      const text = String((reply as { text?: unknown } | null)?.text ?? "").trim();
      if (text && acceptable(text, input)) return EventRecap.parse({ text, source: "ai" });
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== "upstream_failed") throw error;
      return fallback;
    }
  }
  return fallback;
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
        about: sql<string>`coalesce(${events.info}->>'description', '')`,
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
    const compose = sources.compose ?? ((input) => draftRecap(input));
    const { event, facts } = initial;
    const safe = (text: string) => (draftReference(text) ? text : "");
    const input = {
      title: safe(event.title),
      about: safe(event.about).slice(0, 500),
      type: event.template_id ? eventTemplate(event.template_id).name : "",
      facts,
    };
    const result = await compose(input, {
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
