/**
 * 画像服务里和数据库无关的部分：事实行与 Fact 的互转、清单、阶段、原话核对、联系方式拦截。
 * 语义来自画像实验台（infra/librechat/profile-lab）试跑定下来的做法，见 tasks/22-profile-skill/ui-tools-draft.md。
 */
import { blockFieldRoles, BUILTIN_LENSES, getBlock, PROFILE_STAGES } from "@jiaoji/schema";
import type { ChecklistState, Fact, LensConfig, ProfileStage, SourceRef } from "@jiaoji/schema";
import type { facts as factsTable } from "./db";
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
  /** 活动专属内容只在本次入场内复用，不属于对外来源信息。 */
  admissionId?: string;
  /** 本人带入的报名内容。仅用于核对和避免重复，发布页不含来源标记。 */
  registration?: { field: "role" | "skills"; key: string; edited?: boolean };
  /** 来自哪张选项卡 */
  card?: string;
  /** 最后一次是谁改的：本人改过的内容，AI 不能再改回去 */
  by: "ai" | "user";
  confirmedAt?: string;
  /** 本人改错后保留最早的原始依据，仅本人核对时可读。 */
  original?: { source: SourceRef; origin: Origin; quote?: string };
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
    // 镜头配置里还写着 seeking（D22 之前的叫法）；给模型和界面的一律叫 purpose，免得它去写“本场想找”
    entries.push({
      item: key === "seeking" ? item.replace("seeking", "purpose") : item,
      key: key === "seeking" ? "purpose" : key,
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

const squash = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");

/** quote 是不是本人在对话里真说过的话（去掉空白和标点后是某条消息的子串）。无法核实时按推断处理 */
export function quoteIsVerbatim(quote: string, texts: string[] | null): boolean {
  if (texts === null) return false;
  const q = squash(quote);
  return q.length > 0 && texts.some((t) => squash(t).includes(q));
}

const top = (path: string) => path.split(/[.[]/)[0]!;

/**
 * “能给”是在替本人对别人做承诺：offers、collaboration，以及别的积木里 x-role 为 offer 的字段（例如经历的 resources）。
 * 看的是这一次写入有没有碰到这些内容，而不是整条事实。
 */
export function touchesOffer(
  block: string,
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown>,
): boolean {
  const changed = (a: unknown, b: unknown) =>
    JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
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

/**
 * 内容太薄的事实：只有一个标题、描述类字段是空的。
 * 试跑里模型常常只填标题（例如“能给”只写“数据管线提速”），页面上就剩一行光秃秃的字。
 * 这里按块类型列出该补的字段，随 propose 的结果和“看初稿”的切换一起返回给模型，让它在本人面前补完。
 */
const THIN_RULES: Record<
  string,
  Array<{
    field: string;
    hint: string;
    any?: string[];
    label: (d: Record<string, unknown>) => string;
  }>
> = {
  experience: [
    {
      field: "period",
      any: ["period", "start"],
      hint: "时间，例如 2021-07 至今",
      label: (d) => String(d.title ?? ""),
    },
    {
      field: "details",
      any: ["details", "resources"],
      hint: "做了什么，1–3 句，写具体的事和结果",
      label: (d) => String(d.title ?? ""),
    },
  ],
  offers: [
    {
      field: "description",
      hint: "什么情况下可以找他、能帮到什么程度，一两句",
      label: (d) => String(d.title ?? ""),
    },
  ],
  projects: [
    {
      field: "description",
      hint: "做了什么、他负责哪一块、结果怎样，一两句",
      label: (d) => String(d.title ?? ""),
    },
  ],
  interests: [
    {
      field: "description",
      any: ["description", "note"],
      hint: "具体怎么玩、玩到什么程度，一句话",
      label: (d) => String(d.title ?? ""),
    },
  ],
  seeking: [
    {
      field: "detail",
      hint: "想找什么样的人、要对方帮什么，一句话",
      label: (d) => String(d.title ?? ""),
    },
  ],
  links: [
    {
      field: "description",
      hint: "这个链接是什么、他在里面做了什么，一句话",
      label: (d) => String(d.title ?? ""),
    },
  ],
};

const BLOCK_LABEL: Record<string, string> = {
  experience: "经历",
  offers: "能给",
  projects: "作品",
  interests: "兴趣",
  seeking: "想找",
  links: "链接",
  about: "关于我",
};

const filled = (v: unknown) =>
  Array.isArray(v) ? v.length > 0 : typeof v === "string" ? v.trim().length > 0 : v != null;

export function thinNotes(rows: Array<{ blockType: string; data: unknown }>): string[] {
  const out: string[] = [];
  for (const row of rows) {
    const d = (row.data ?? {}) as Record<string, unknown>;
    if (row.blockType === "about") {
      if (d.kind === "now" && /^\s*now\s*$/i.test(String(d.position ?? "")))
        out.push("关于我·现在在做什么：position 要写职位，例如“前端工程师 @ 小屋科技”，不要写 now");
      else if (d.kind === "now" && !filled(d.paragraphs))
        out.push("关于我·现在在做什么：只有一个职位，缺 paragraphs（现在手上做的事，1–2 句）");
      continue;
    }
    const missing = (THIN_RULES[row.blockType] ?? []).filter(
      (r) => !(r.any ?? [r.field]).some((k) => filled(d[k])),
    );
    if (missing.length)
      out.push(
        `${BLOCK_LABEL[row.blockType]}「${missing[0]!.label(d)}」缺 ${missing.map((m) => `${m.field}（${m.hint}）`).join("；")}`,
      );
  }
  return out;
}

/**
 * 这一页现在够不够发：只看本人已确认的内容。
 * 给模型（get_context、切到 review）和界面（发布前的提示）用，让“内容不足”由服务端算，而不是各处凭感觉。
 */
export interface Readiness {
  level: "thin" | "fair" | "good";
  /** 缺什么 */
  missing: string[];
  /** 已经写了但太薄的 */
  thin: string[];
  /** 给本人看的一句话 */
  message: string;
}

const EVIDENCE_TYPES = [
  "experience",
  "education",
  "projects",
  "featured",
  "publications",
  "awards",
  "repos",
];
function readinessGaps(
  count: (...types: string[]) => number,
  casual: boolean,
  total: number,
  floorThin: number,
) {
  const missing: string[] = [];
  if (!count("cover", "about")) missing.push("还没有一句话定位或自我介绍");
  if (!casual && !count("experience", "education"))
    missing.push("没有工作或学业经历（角色、时间、做什么）");
  if (!casual && !count("experience", "projects", "featured", "publications"))
    missing.push("没有经历或作品，别人看不到你做过什么");
  if (!casual && !count("offers")) missing.push("没有“能给”，别人不知道能为什么事找你");
  if (total < floorThin)
    missing.push(`已确认的内容只有 ${total} 条（至少要有 ${floorThin} 条才像一页）`);
  return missing;
}
export function readinessOf(
  rows: Array<{ blockType: string; data: unknown; status: string }>,
  lensKind?: string,
): Readiness {
  const confirmed = rows.filter((r) => r.status === "confirmed");
  const count = (...types: string[]) => confirmed.filter((r) => types.includes(r.blockType)).length;
  // 休闲局的页面本来就轻，门槛放低一点
  const casual = lensKind === "casual";
  const [floorThin, floorFair] = casual ? [5, 8] : [8, 12];
  const evidence = count(...EVIDENCE_TYPES);
  const missing = readinessGaps(count, casual, confirmed.length, floorThin);
  const thin = thinNotes(confirmed);
  const level =
    missing.length >= 2 || confirmed.length < floorThin
      ? "thin"
      : missing.length === 1 ||
          confirmed.length < floorFair ||
          (!casual && evidence < 2) ||
          thin.length >= 3
        ? "fair"
        : "good";
  const message =
    level === "thin"
      ? "现在内容还很少，发布后页面会比较空，别人很难看出你是谁、能找你做什么。"
      : level === "fair"
        ? "已经能看了，再补几条会更好：" + [...missing, ...thin].slice(0, 2).join("；")
        : "内容够用了。";
  return { level, missing, thin, message };
}
