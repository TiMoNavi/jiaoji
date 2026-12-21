/**
 * 页面选用规则的检查器。
 *
 * 为什么有它：原型（prototypes/profile-module-selection.md）把“AI 拼页面”的规则写成了八条文字，
 * 靠模型自觉遵守；有几条互相打架（“无法判断是否重复就交给用户选择”没说怎么判断），
 * 有几条和已定的决定冲突（页面上的“这场想认识”，见 D22：想找谁交给找人模块）。
 * 这里把能机器判断的规则写成代码：给一份已经按访问者裁剪过的 profileData，返回逐条违规，
 * 每条带规则编号、涉及的积木和事实，以及“建议保留哪一条”。服务端写入前、编辑器、实验台预览都能用同一个函数。
 *
 * 检查的是“这位访问者实际会看到的页面”（buildPageModel 之后），不是存储里的全部事实：
 * 草稿、撤回、被裁剪掉的事实不算重复。
 *
 * 不在这里检查的（交给别处）：事实本身合不合格（schema）、一个积木最多几条（schema 的 maxFacts）、
 * 受众和 AI 用途（policy）、事实的出处与 quote（画像服务）。
 */
import type { Fact, ProfileData } from "@jiaoji/schema";
import { buildPageModel, type PageModel, type Section } from "./model";

export type RuleId =
  | "cover-required"
  | "slot-once"
  | "fact-once"
  | "dup-text"
  | "dup-media"
  | "dup-link"
  | "stat-basis"
  | "cloud-size"
  | "page-length";

export interface CompositionIssue {
  rule: RuleId;
  /** error：不该这样发布；warn：建议处理，但不阻止 */
  severity: "error" | "warn";
  message: string;
  blockIds: string[];
  factIds: string[];
  /** 重复类问题里，建议保留的那条事实（来源更明确、已确认的优先）；其余由本人选择，代码不静默删除 */
  keep?: string;
}

/**
 * 规则的参数。全部可以改：开关、严重程度、阈值、哪些积木算例外。
 * 默认值是现在的口径（DEFAULT_COMPOSITION）；按活动类型、按镜头换一套就传 `config` 覆盖需要改的几项，
 * 不用动检查代码。AI 写入时的“可以 / 不可以”，和编辑器里的提示，读的是同一份配置。
 */
export interface CompositionConfig {
  /** 逐条规则的开关和严重程度；没写的按默认 */
  rules: Partial<Record<RuleId, { enabled?: boolean; severity?: "error" | "warn" }>>;
  /** 可以出现多次的积木类型；其余类型在一页里最多出现一次（同一个语义槽位不放两份） */
  repeatable: string[];
  /** 页面太长：超过这么多个栏目，读的人会在中途离开 */
  maxSections: number;
  /** 词块积木少于这个词数，页面上会退成一行标签 */
  cloudMin: number;
  /** 词块类积木（词很短，查重用“相等或包含”） */
  wordBlocks: string[];
  /** 不参与文本查重的积木：封面一句话和关于我里的简介本来就会说同一件事；联系方式不挂事实 */
  skipTextBlocks: string[];
  /** 文本相似度的阈值 */
  similarity: {
    /** 短的被长的包含，且短的至少几个字（归一后） */
    containMin: number;
    /** 字二元组 Jaccard 的阈值，0–1 */
    jaccard: number;
    /** 短于几个字不做二元组比较 */
    jaccardMinLength: number;
    /** 词块里“包含”判断的最短字数 */
    wordContainMin: number;
  };
}

export const DEFAULT_COMPOSITION: CompositionConfig = {
  rules: {},
  repeatable: ["text", "quote", "projects", "links"],
  maxSections: 14,
  cloudMin: 3,
  wordBlocks: ["strengths", "traits"],
  skipTextBlocks: ["cover", "contact"],
  similarity: { containMin: 4, jaccard: 0.75, jaccardMinLength: 6, wordContainMin: 3 },
};

export type CompositionOptions = Partial<Omit<CompositionConfig, "rules" | "similarity">> & {
  rules?: CompositionConfig["rules"];
  similarity?: Partial<CompositionConfig["similarity"]>;
};

export function resolveComposition(o: CompositionOptions = {}): CompositionConfig {
  return {
    ...DEFAULT_COMPOSITION,
    ...o,
    rules: { ...DEFAULT_COMPOSITION.rules, ...o.rules },
    similarity: { ...DEFAULT_COMPOSITION.similarity, ...o.similarity },
  } as CompositionConfig;
}

/** 兼容旧引用 */
export const MAX_SECTIONS = DEFAULT_COMPOSITION.maxSections;

/** 来源的可信排序：本人编辑 > 访谈里说的 > 资料 > 链接 > 测评 > 照片 */
const SOURCE_RANK: Record<string, number> = {
  user_edit: 5,
  interview: 4,
  file: 3,
  link: 2,
  assessment: 1,
  photo: 0,
};

function rank(f: Fact): number {
  return (f.status === "confirmed" ? 10 : 0) + (SOURCE_RANK[f.source.kind] ?? 0);
}

/** 比较前的归一：小写、去掉空白和标点 */
export function normalize(text: string): string {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}

function bigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < text.length - 1; i++) out.add(text.slice(i, i + 2));
  return out;
}

/** 两段文字像不像：归一后相等、或者短的被长的包含（≥4 字）、或者字二元组的 Jaccard ≥ 0.75 */
export function similar(
  a: string,
  b: string,
  t: CompositionConfig["similarity"] = DEFAULT_COMPOSITION.similarity,
): boolean {
  const x = normalize(a);
  const y = normalize(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length >= t.containMin && long.includes(short)) return true;
  if (short.length < t.jaccardMinLength) return false;
  const sa = bigrams(x);
  const sb = bigrams(y);
  let hit = 0;
  for (const g of sa) if (sb.has(g)) hit++;
  return hit / (sa.size + sb.size - hit) >= t.jaccard;
}

/** 词块类积木里的词很短（2–4 字），用“相等或包含”判断，不用二元组 */
function wordsSimilar(a: string, b: string, min: number): boolean {
  const x = normalize(a);
  const y = normalize(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= min && long.includes(short);
}

function urlKey(url: string): string {
  return url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "");
}

/** 在事实的 data 里找所有图片引用（有 src 或 mediaId 的对象）和链接（url / href 字符串） */
function walk(value: unknown, onImage: (key: string) => void, onLink: (key: string) => void): void {
  if (Array.isArray(value)) {
    for (const v of value) walk(v, onImage, onLink);
    return;
  }
  if (!value || typeof value !== "object") return;
  const o = value as Record<string, unknown>;
  if (typeof o.mediaId === "string") onImage(`media:${o.mediaId}`);
  else if (typeof o.src === "string") onImage(`src:${o.src}`);
  for (const [k, v] of Object.entries(o)) {
    if ((k === "url" || k === "href") && typeof v === "string" && /^https?:\/\//i.test(v))
      onLink(urlKey(v));
    else walk(v, onImage, onLink);
  }
}

function owners<K>(
  map: Map<K, Array<{ section: Section; fact: Fact }>>,
  key: K,
  entry: { section: Section; fact: Fact },
) {
  const list = map.get(key);
  if (list) list.push(entry);
  else map.set(key, [entry]);
}

export function checkComposition(
  profile: ProfileData,
  model: PageModel = buildPageModel(profile),
  options: CompositionOptions = {},
): CompositionIssue[] {
  const cfg = resolveComposition(options);
  const REPEATABLE = new Set(cfg.repeatable);
  const WORD_BLOCKS = new Set(cfg.wordBlocks);
  const SKIP_TEXT = new Set(cfg.skipTextBlocks);
  const raw: CompositionIssue[] = [];
  const issues = {
    push(...items: CompositionIssue[]) {
      for (const i of items) {
        const r = cfg.rules[i.rule];
        if (r?.enabled === false) continue;
        raw.push(r?.severity ? { ...i, severity: r.severity } : i);
      }
    },
  };
  const sections = model.sections;

  // 1. cover 必须存在
  if (!sections.some((s) => s.node.type === "cover")) {
    issues.push({
      rule: "cover-required",
      severity: "error",
      message: "页面没有封面（cover）",
      blockIds: [],
      factIds: [],
    });
  }

  // 2. 同一个语义槽位只放一份
  const byType = new Map<string, Section[]>();
  for (const s of sections) byType.set(s.node.type, [...(byType.get(s.node.type) ?? []), s]);
  for (const [type, list] of byType) {
    if (list.length > 1 && !REPEATABLE.has(type)) {
      issues.push({
        rule: "slot-once",
        severity: "error",
        message: `“${list[0]!.title}”（${type}）在一页里出现了 ${list.length} 次，同一个槽位只放一份`,
        blockIds: list.map((s) => s.node.id),
        factIds: list.flatMap((s) => s.facts.map((f) => f.id)),
      });
    }
  }

  // 3. 同一条事实只在一个地方展示
  const shown = new Map<string, Section[]>();
  for (const s of sections)
    for (const f of s.facts) shown.set(f.id, [...(shown.get(f.id) ?? []), s]);
  for (const [id, list] of shown) {
    if (list.length > 1) {
      issues.push({
        rule: "fact-once",
        severity: "error",
        message: `同一条事实（${id}）出现在 ${list.length} 个栏目里`,
        blockIds: list.map((s) => s.node.id),
        factIds: [id],
        keep: id,
      });
    }
  }

  // 4. 近似重复的文本（跨栏目、跨积木）
  const entries = sections.flatMap((s) => s.facts.map((fact) => ({ section: s, fact })));
  const textual = entries.filter((e) => !SKIP_TEXT.has(e.section.node.type));
  const seen = new Set<string>();
  for (let i = 0; i < textual.length; i++) {
    for (let j = i + 1; j < textual.length; j++) {
      const a = textual[i]!;
      const b = textual[j]!;
      if (a.fact.id === b.fact.id) continue;
      const word = WORD_BLOCKS.has(a.section.node.type) && WORD_BLOCKS.has(b.section.node.type);
      const wordA = WORD_BLOCKS.has(a.section.node.type);
      const wordB = WORD_BLOCKS.has(b.section.node.type);
      if (wordA !== wordB) continue; // 词和长文本不比
      const same = word
        ? wordsSimilar(a.fact.text, b.fact.text, cfg.similarity.wordContainMin)
        : similar(a.fact.text, b.fact.text, cfg.similarity);
      if (!same) continue;
      const key = [a.fact.id, b.fact.id].sort().join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      issues.push({
        rule: "dup-text",
        severity: "warn",
        message: `“${a.fact.text.slice(0, 20)}”和“${b.fact.text.slice(0, 20)}”说的是同一件事（${a.section.node.type} / ${b.section.node.type}）`,
        blockIds: [a.section.node.id, b.section.node.id],
        factIds: [a.fact.id, b.fact.id],
        keep: rank(a.fact) >= rank(b.fact) ? a.fact.id : b.fact.id,
      });
    }
  }

  // 5. 同一张图、同一个链接只出现一次
  const images = new Map<string, Array<{ section: Section; fact: Fact }>>();
  const links = new Map<string, Array<{ section: Section; fact: Fact }>>();
  for (const e of entries) {
    const mine = new Set<string>();
    const mineLinks = new Set<string>();
    walk(
      e.fact.data,
      (k) => !mine.has(k) && (mine.add(k), owners(images, k, e)),
      (k) => !mineLinks.has(k) && (mineLinks.add(k), owners(links, k, e)),
    );
  }
  for (const [kind, map] of [
    ["dup-media", images],
    ["dup-link", links],
  ] as const) {
    for (const [key, list] of map) {
      const ids = [...new Set(list.map((e) => e.fact.id))];
      if (ids.length < 2) continue;
      issues.push({
        rule: kind,
        severity: "warn",
        message:
          kind === "dup-media"
            ? `同一张图（${key.slice(0, 40)}）用在了 ${ids.length} 条事实里`
            : `同一个链接（${key.slice(0, 40)}）出现了 ${ids.length} 次`,
        blockIds: [...new Set(list.map((e) => e.section.node.id))],
        factIds: ids,
        keep: list.slice().sort((a, b) => rank(b.fact) - rank(a.fact))[0]!.fact.id,
      });
    }
  }

  // 6. 数字必须写口径
  for (const s of sections) {
    if (s.node.type !== "stats") continue;
    const bad = s.facts.filter((f) => !(f.data as { basis?: string }).basis);
    if (bad.length) {
      issues.push({
        rule: "stat-basis",
        severity: "error",
        message: `${bad.length} 个数字没有写口径（时间范围、统计范围），口径不明的数字不写`,
        blockIds: [s.node.id],
        factIds: bad.map((f) => f.id),
      });
    }
  }

  // 7. 词块：不足 3 个词会退成标签行（页面不会坏，但提示一下）
  for (const s of sections) {
    const cloudy = WORD_BLOCKS.has(s.node.type);
    if (cloudy && s.facts.length < cfg.cloudMin) {
      issues.push({
        rule: "cloud-size",
        severity: "warn",
        message: `“${s.title}”只有 ${s.facts.length} 个词，不足 ${cfg.cloudMin} 个，页面上会显示成一行标签而不是词块`,
        blockIds: [s.node.id],
        factIds: s.facts.map((f) => f.id),
      });
    }
  }

  // 8. 页面长度
  if (sections.length > cfg.maxSections) {
    issues.push({
      rule: "page-length",
      severity: "warn",
      message: `页面有 ${sections.length} 个栏目（超过 ${cfg.maxSections}），建议收一收：把最想让人看的放前面，其余隐藏`,
      blockIds: sections.slice(cfg.maxSections).map((s) => s.node.id),
      factIds: [],
    });
  }

  return raw;
}
