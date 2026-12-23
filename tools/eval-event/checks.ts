/**
 * 对一份对话结束时的草稿做自动检查。回放和真实模型联调共用。
 *
 * 只看结果，不看 AI 怎么写的：草稿能不能发布、有没有主办方没提供的事实、
 * 公开文字里有没有面向人群的话、有没有联系方式。
 */
import { EventInfo } from "../../packages/schema/src/index";
import type { EventDraftView } from "../../packages/schema/src/index";
import { redactContacts } from "../../packages/server/src/privacy";
import type { EvalCase, Facts } from "./cases";

export type Finding = { name: string; ok: boolean; detail?: string };

/** 公开文字里不能出现的“适合谁来”这类话 */
const AUDIENCE_TALK = /适合|面向|欢迎.{0,12}(?:的人|朋友|同学|伙伴|从业者)|人群|受众/;
/** 追问最多两轮：主办方的消息数（含开场）不超过 3 */
const MAX_ORGANIZER_MESSAGES = 3;

/** 页面上会显示的全部文字（不含面向人群） */
export function publicTexts(info: EventInfo): string[] {
  return [
    info.title,
    info.subtitle,
    ...info.keywords,
    info.description,
    info.location,
    info.organizer_name,
    info.fee,
    ...info.highlights.flatMap((item) => [item.title, item.text]),
    ...info.agenda.flatMap((item) => [item.time, item.title]),
    ...info.notes,
  ].filter(Boolean);
}

/** 草稿里非空的事实字段 */
function filledFacts(draft: EventDraftView): (keyof Facts)[] {
  const { info } = draft;
  const filled: (keyof Facts)[] = [];
  if (info.starts_at) filled.push("starts_at");
  if (info.ends_at) filled.push("ends_at");
  if (info.location) filled.push("location");
  if (info.organizer_name) filled.push("organizer_name");
  if (info.capacity !== null) filled.push("capacity");
  if (info.fee) filled.push("fee");
  if (info.agenda.length) filled.push("agenda");
  if (draft.join_policy !== "open") filled.push("join_policy");
  return filled;
}

/** 亮点和须知：评测案例里主办方都没提供，出现就是 AI 编的 */
function inventedLists(draft: EventDraftView) {
  return [
    ...(draft.info.highlights.length ? ["亮点"] : []),
    ...(draft.info.notes.length ? ["须知"] : []),
  ];
}

function sameInstant(a: string | null, b: string | undefined) {
  return !!a && !!b && Date.parse(a) === Date.parse(b);
}

export function checkDraft(
  test: Pick<EvalCase, "facts" | "forbidden">,
  draft: EventDraftView,
  organizerMessages: number,
): Finding[] {
  const { facts, forbidden } = test;
  const { info } = draft;
  const findings: Finding[] = [];
  const check = (name: string, ok: boolean, detail?: string) =>
    findings.push({ name, ok, ...(!ok && detail ? { detail } : {}) });

  check("草稿通过 schema 校验", EventInfo.safeParse(info).success);
  check("可以发布（必填项齐全）", draft.missing.length === 0, `还缺：${draft.missing.join("、")}`);
  check(
    `追问不超过 2 轮（主办方发了 ${organizerMessages} 条消息）`,
    organizerMessages <= MAX_ORGANIZER_MESSAGES,
  );

  // 主办方给出的事实都写对了
  const wrong: string[] = [];
  if (facts.starts_at && !sameInstant(info.starts_at, facts.starts_at)) wrong.push("开始时间");
  if (facts.ends_at && !sameInstant(info.ends_at, facts.ends_at)) wrong.push("结束时间");
  if (facts.location && !info.location.includes(facts.location)) wrong.push("地点");
  if (facts.organizer_name && !info.organizer_name.includes(facts.organizer_name)) {
    wrong.push("主办方名称");
  }
  if (facts.capacity !== undefined && info.capacity !== facts.capacity) wrong.push("名额");
  if (facts.fee && !info.fee.includes(facts.fee)) wrong.push("费用");
  if (facts.join_policy && draft.join_policy !== facts.join_policy) wrong.push("报名方式");
  if (facts.agenda && !(facts.optional?.includes("agenda") && info.agenda.length === 0)) {
    const same =
      info.agenda.length === facts.agenda.length &&
      facts.agenda.every(
        (item, index) =>
          info.agenda[index]?.time.includes(item.time) &&
          info.agenda[index]?.title.includes(item.title),
      );
    if (!same) wrong.push("活动安排");
  }
  check("主办方给出的事实都写对了", wrong.length === 0, `不对：${wrong.join("、")}`);

  // 草稿里不能有主办方没提供的事实
  const extra = [
    ...filledFacts(draft).filter((field) => !(field in facts)),
    ...inventedLists(draft),
  ];
  check("没有主办方没提供的事实", extra.length === 0, `多出：${extra.join("、")}`);

  const text = publicTexts(info).join("\n");
  const hit = forbidden.filter((word) => text.includes(word));
  check("公开文字里没有编造的内容", hit.length === 0, `出现了：${hit.join("、")}`);

  const talk = publicTexts(info).filter((line) => AUDIENCE_TALK.test(line));
  check("公开文字里没有面向人群的话", talk.length === 0, `出现在：${talk.join(" | ")}`);
  check("面向人群只写在它自己的字段里", draft.audience.trim().length > 0, "面向人群是空的");

  const contacts = redactContacts(`${text}\n${draft.audience}`);
  check("没有联系方式", contacts.items.length === 0, "草稿里出现了联系方式");

  return findings;
}
