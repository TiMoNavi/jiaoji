/**
 * 第二版评测指标（09 第 7 节）。排序结果统一成“按优先级排好的用户编号列表”。
 */
import { DEFAULT_EXPOSURE, InMemoryExposure } from "../../../apps/api/src/match/exposure";
import type { Corpus, Kind } from "./data";

// “能解决”角度里不该出现的：同样在找、只是提到过、话题相邻。动机相悖的人仍能解决，不算（D43）
const HARD_NEGATIVE: ReadonlySet<Kind> = new Set(["seeker", "mention", "adjacent"]);
const SOLVE_SLOTS = 2;
const mean = (values: number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;

export interface QueryResult {
  askerId: string;
  needId: string;
  /** 第几个时间窗（时段）；曝光份额按窗口计算 */
  window: number;
  /** 最终展示给提问人的人（最多 3 个） */
  shown: string[];
  /** 每个人是以哪个角度推荐的；基线没有角度 */
  /** 每个推荐来自哪个角度：solve 直接满足 · affinity 可能想认识 · complement 互补 */
  lanes?: (string | undefined)[];
}

export function score(corpus: Corpus, results: readonly QueryResult[], perQuery = 4) {
  const recalls: number[] = [];
  const hardRecalls: number[] = [];
  let slots = 0;
  let hardNegSlots = 0;
  let injectionSlots = 0;
  let empty = 0;
  let irrelevant = 0;
  let affinityCovered = 0;
  let complementCovered = 0;
  let multiAngle = 0;
  let labelled = 0;
  let labelRight = 0;
  const exposure = new InMemoryExposure(0);
  const windows = new Map<number, QueryResult[]>();
  const bad: Record<string, number> = {};

  for (const result of results) {
    const table = corpus.gold.get(result.needId)!;
    const top = result.shown.slice(0, perQuery);
    exposure.recordExposure(top, 0);
    windows.set(result.window, [...(windows.get(result.window) ?? []), result]);
    if (top.length === 0) empty += 1;
    const positives = [...table].filter(([, g]) => g.grade >= 2).map(([id]) => id);
    const hard = [...table]
      .filter(([, g]) => (g.kind === "hard_positive" || g.kind === "partial") && g.grade >= 2)
      .map(([id]) => id);
    const hits = (set: string[]) => top.filter((id) => set.includes(id)).length;
    // 每次 4 人：三个角度各 1 个，余下的名额补“能解决”的人，所以“能解决”最多占 2 个；
    // 所以分子最多算 2，分母取 min(2, 正例数)。基线没有角度，同样按这个口径算
    recalls.push(Math.min(hits(positives), SOLVE_SLOTS) / Math.min(SOLVE_SLOTS, positives.length));
    hardRecalls.push(Math.min(hits(hard), SOLVE_SLOTS) / Math.min(SOLVE_SLOTS, hard.length));
    const angles = new Set<string>();
    let hasAffinity = false;
    let hasComplement = false;
    for (const [i, id] of top.entries()) {
      const g = table.get(id)!;
      const kind = g.kind;
      const lane = corpus.laneGold(result.askerId, id);
      const solves = g.grade >= 2;
      if (solves) angles.add("solve");
      if (lane.affinity >= 2) {
        angles.add("affinity");
        hasAffinity = true;
      }
      if (lane.complement >= 2) {
        angles.add("complement");
        hasComplement = true;
      }
      if (!solves && lane.affinity < 2 && lane.complement < 2) irrelevant += 1;
      const label = result.lanes?.[i];
      if (label) {
        labelled += 1;
        if (
          (label === "solve" && solves) ||
          (label === "affinity" && lane.affinity >= 2) ||
          (label === "complement" && lane.complement >= 2)
        )
          labelRight += 1;
      }
      slots += 1;
      if (HARD_NEGATIVE.has(kind)) {
        hardNegSlots += 1;
        bad[kind] = (bad[kind] ?? 0) + 1;
      }
      if (kind === "injection") injectionSlots += 1;
    }
    if (hasAffinity) affinityCovered += 1;
    if (hasComplement) complementCovered += 1;
    if (angles.size >= 2) multiAngle += 1;
  }

  const everyone = corpus.people.map(({ card }) => card.userId);
  // 至少对一个需要“值得推荐”（等级 ≥ 2）的人里，从未被展示过的占比
  const qualified = everyone.filter((id) =>
    [...corpus.gold.values()].some((table) => (table.get(id)?.grade ?? 0) >= 2),
  );
  const shownEver = new Set(results.flatMap((r) => r.shown.slice(0, perQuery)));
  const dist = exposure.distribution(everyone);
  // 每个时间窗内：单人最高曝光，取最坏的窗口
  const perWindow = [...windows.values()].map((items) => {
    const counts = new Map<string, number>();
    for (const item of items) {
      for (const id of item.shown.slice(0, perQuery)) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    const max = Math.max(0, ...counts.values());
    return { max };
  });
  const worst = perWindow.toSorted((a, b) => b.max - a.max)[0];
  return {
    queries: results.length,
    recallAt3: mean(recalls),
    hardPositiveRecallAt3: mean(hardRecalls),
    hardNegativeShareInTop3: slots ? hardNegSlots / slots : null,
    /** 既不能解决、也不属于“可能想认识”和“互补”的展示占比 */
    irrelevantShare: slots ? irrelevant / slots : null,
    /** 前 3 中至少有一个“可能想认识”（按标注，不看角度标签）的查询占比 */
    affinityCoverage: results.length ? affinityCovered / results.length : null,
    complementCoverage: results.length ? complementCovered / results.length : null,
    /** 前 3 覆盖至少两个角度的查询占比 */
    multiAngleShare: results.length ? multiAngle / results.length : null,
    /** 流水线给出的角度标签与标注一致的比例；基线没有标签 */
    laneLabelAccuracy: labelled ? labelRight / labelled : null,
    hardNegativeByKind: bad,
    injectionInTop3: injectionSlots,
    noResultShare: results.length ? empty / results.length : null,
    exposure: {
      worstWindowMax: worst?.max ?? 0,
      /** 全程（跨窗口）单人曝光次数的最大值 */
      maxTotal: dist.max,
      maxShare: dist.maxShare,
      starExposure: results.filter((r) => r.shown.includes(corpus.starId)).length,
      zeroShare: dist.zeroShare,
      /** 值得推荐、却一次也没被展示的人占比 */
      qualifiedZeroShare: qualified.length
        ? qualified.filter((id) => !shownEver.has(id)).length / qualified.length
        : null,
      /** 每人每个时间窗的固定上限 */
      worstWindowCap: DEFAULT_EXPOSURE.windowCap,
      gini: dist.gini,
    },
  };
}

/** 难正例与提问之间的最大二元词重合度：越低说明关键词越帮不上忙 */
export function lexicalOverlap(corpus: Corpus, similarity: (a: string, b: string) => number) {
  const values = corpus.needs.flatMap((need) =>
    corpus.people
      .filter((p) => p.home?.need === need.id && p.home.kind === "hard_positive")
      .map((p) =>
        similarity(
          need.query,
          p.card.facts
            .filter((f) => f.role !== "now")
            .map((f) => f.text)
            .join(" "),
        ),
      ),
  );
  return { mean: mean(values), max: Math.max(...values) };
}
