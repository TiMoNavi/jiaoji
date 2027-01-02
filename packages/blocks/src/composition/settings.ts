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

export type ReportIssue = (issue: CompositionIssue) => void;
