/**
 * 画像服务里和数据库无关的部分：事实行与 Fact 的互转、清单、阶段、原话核对、联系方式拦截。
 * 语义来自画像实验台（infra/librechat/profile-lab）试跑定下来的做法，见 tasks/22-profile-skill/ui-tools-draft.md。
 */
import { blockFieldRoles, BUILTIN_LENSES, getBlock, PROFILE_STAGES } from "@jiaoji/schema";
import type { ChecklistState, Fact, LensConfig, ProfileStage, SourceRef } from "@jiaoji/schema";
import type { facts as factsTable } from "@jiaoji/db";
import { parseChecklistItem } from "@jiaoji/schema";

export type FactRow = typeof factsTable.$inferSelect;

/** 事实怎么来的。picked = 本人在选项卡上点中的；user = 本人在界面上自己改的 */
export type Origin = "said" | "material" | "inferred" | "picked" | "user";

/** 存在 facts.source_ref 里的额外信息（表里没有单独的列） */
export interface FactMeta {
  /** 出处（SourceRef）；用户编辑时为 { kind: "user_edit" } */
  src?: SourceRef;
  origin: Origin;
  quote?: string;
  /** 来自哪张选项卡 */
  card?: string;
  /** 最后一次是谁改的：本人改过的内容，AI 不能再改回去 */
  by: "ai" | "user";
  confirmedAt?: string;
}

export function metaOf(row: Pick<FactRow, "sourceRef" | "sourceKind">): FactMeta {
  const raw = (row.sourceRef ?? {}) as Partial<FactMeta>;
  return { origin: "said", by: "ai", ...raw };
}

export function sourceOf(row: Pick<FactRow, "sourceRef" | "sourceKind">): SourceRef {
  const meta = metaOf(row);
  if (meta.src) return meta.src;
  return row.sourceKind === "user_edit" ? { kind: "user_edit" } : { kind: "interview" };
}

export function toFact(row: FactRow): Fact {
  return {
    id: row.id,
    role: row.role as Fact["role"],
    block: row.blockType,
    text: row.text,
    data: (row.data ?? {}) as Record<string, unknown>,
    audience: row.audience as Fact["audience"],
    aiUse: row.aiUse as Fact["aiUse"],
    eventId: row.eventId,
    source: sourceOf(row),
    status: row.status as Fact["status"],
    rev: row.rev,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/* ---------------------------------- 阶段 ---------------------------------- */

const STAGE_ORDER = PROFILE_STAGES.map((s) => s.id);
export const stageIndex = (stage: string) => STAGE_ORDER.indexOf(stage as ProfileStage);

/** 写进哪种积木，说明访谈走到了哪一段。阶段由服务端按写入推进，模型只在看初稿和往回走时切换。 */
const STAGE_OF_BLOCK: Record<string, ProfileStage> = {
  cover: "opening",
  about: "opening",
  experience: "experience",
  projects: "experience",
  featured: "experience",
  offers: "experience",
  collaboration: "experience",
  education: "experience",
  stack: "experience",
  purpose: "purpose",
  interests: "extras",
  links: "extras",
  gallery: "extras",
  text: "extras",
};

/** 只往前推，不自动进入看初稿；已经在看初稿时补写内容也不往回跳 */
export function advancedStage(current: string, block: string): ProfileStage | null {
  const target = STAGE_OF_BLOCK[block];
  if (!target) return null;
  const from = stageIndex(current);
  if (stageIndex(target) <= from || from >= stageIndex("review")) return null;
  return target;
}

export const stagePhase = (stage: string) =>
  PROFILE_STAGES.find((s) => s.id === stage)?.phase ?? "P1_opening";

/* ---------------------------------- 清单 ---------------------------------- */

const SPECIAL_LABEL: Record<string, string> = {
  headline: "一句话定位",
  now: "现在在做",
  photo: "照片",
  contact: "联系方式",
};

/** 清单项对应的积木：写 seeking 的镜头配置按 D22 改成 purpose 计 */
function blockOfKey(key: string): string | null {
  if (key in SPECIAL_LABEL) return null;
  if (key === "seeking") return "purpose";
  return getBlock(key) ? key : "";
}

export interface ChecklistInput {
  lens: LensConfig;
  stage: string;
  /** 只统计已确认的事实：AI 推断、等本人确认的不算 */
  facts: Pick<FactRow, "blockType" | "data" | "status">[];
  contactOpened: boolean;
  hasPhoto: boolean;
}

export function checklistOf(input: ChecklistInput): ChecklistState {
  const ok = input.facts.filter((f) => f.status === "confirmed");
  const pendingFacts = input.facts.filter((f) => f.status === "draft").length;
  const of = (block: string) => ok.filter((f) => f.blockType === block);
  const data = (f: { data: unknown }) => (f.data ?? {}) as Record<string, unknown>;
  const counts: Record<string, number> = {
    headline: of("cover").filter((f) => data(f).headline).length,
    now: of("about").filter((f) => data(f).kind === "now").length,
    photo: input.hasPhoto ? 1 : 0,
    contact: input.contactOpened ? 1 : 0,
  };
  const entries: ChecklistState["entries"] = [];
  for (const item of input.lens.checklist) {
    const { key, min } = parseChecklistItem(item);
    const block = blockOfKey(key);
    // 没有对应积木的项（例如还没做的 team）不算清单
    if (block === "") continue;
    let count = block === null ? (counts[key] ?? 0) : of(block).length;
    // “能给”：offers，加上经历里写了 resources 的
    if (key === "offers") count += of("experience").filter((f) => data(f).resources).length;
    const required = key !== "contact" && input.lens.blocks[block ?? key]?.required === true;
    entries.push({
      item,
      key,
      label: (SPECIAL_LABEL[key] ?? getBlock(block ?? key)?.label ?? key).slice(0, 40),
      min,
      count,
      done: count >= min,
      required,
    });
  }
  return {
    phase: stagePhase(input.stage) as ChecklistState["phase"],
    entries,
    done: entries.filter((e) => e.done).length,
    total: entries.length,
    pending: pendingFacts,
  };
}

export const defaultLens = () => BUILTIN_LENSES.pro;

/* ------------------------- 联系方式、原话、“能给”的判断 ------------------------- */

const CONTACT_PATTERNS = [
  /[\w.%+-]+@[\w.-]+\.[a-z]{2,}/iu,
  /(?:\+?86[ -]?)?1[3-9]\d(?:[ -]?\d){8}\b/u,
  /(?:微信(?:号)?|wechat|weixin|vx|v信)[：:\s]+[\w-]{3,}/iu,
  /\[(?:CONTACT_[A-Z_]+\d*|手机号\d*|邮箱\d*|微信号\d*)\]/u,
];

/** 联系方式永远不进页面：访谈里可以说，但只能在联系方式面板里填（D23） */
export function containsContact(value: unknown): boolean {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  return CONTACT_PATTERNS.some((re) => re.test(text));
}

const squash = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");

/** quote 是不是本人在对话里真说过的话（去掉空白和标点后是某条消息的子串）。拿不到对话记录时不拦 */
export function quoteIsVerbatim(quote: string, texts: string[] | null): boolean {
  if (texts === null) return true;
  const q = squash(quote);
  return q.length > 0 && texts.some((t) => squash(t).includes(q));
}

const top = (path: string) => path.split(/[.[]/)[0]!;

/**
 * “能给”是在替本人对别人做承诺：offers、collaboration，以及别的积木里 x-role 为 offer 的字段（例如经历的 resources）。
 * 看的是这一次写入有没有碰到这些内容，而不是整条事实。
 */
export function touchesOffer(block: string, before: Record<string, unknown> | undefined, after: Record<string, unknown>): boolean {
  const changed = (a: unknown, b: unknown) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
  if (block === "offers" || block === "collaboration") return changed(before, after);
  if (block === "stack") return false;
  return blockFieldRoles(block)
    .filter((f) => f.role === "offer")
    .some((f) => changed(before?.[top(f.path)], after[top(f.path)]));
}

/** 每个积木类型一页里默认的先后顺序：镜头给的 order，再是注册顺序 */
export function orderIndex(lens: LensConfig, type: string): number {
  const i = lens.order?.indexOf(type) ?? -1;
  return i >= 0 ? i : 1000 + (getBlock(type) ? 0 : 1);
}
