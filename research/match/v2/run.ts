/**
 * 第二版评测的离线运行：基线 + 标注驱动的“理想模型”。
 *   pnpm exec tsx research/match/v2/run.ts
 * 真实模型的成绩在 M2 接上 DeepSeek 后，用同一套指标补测。
 */
import { writeFile } from "node:fs/promises";
import { InMemoryExposure } from "../../../apps/api/src/match/exposure";
import { find } from "../../../apps/api/src/match/pipeline";
import { rankKeyword, rankRoleAware, similarity } from "./baseline";
import type { Ranker } from "./baseline";
import { generate } from "./data";
import { lexicalOverlap, score } from "./metrics";
import type { QueryResult } from "./metrics";
import { fullRosterRecall, oracleModels } from "./oracle";

const corpus = generate();
const byId = new Map(corpus.people.map((p) => [p.card.userId, p]));
const needById = new Map(corpus.needs.map((need) => [need.id, need]));

// 120 次查询分成三个时间窗（开场、进行中、收尾），曝光份额按窗口计算
const windowOf = (i: number) => Math.floor(i / 40);

function runRanker(ranker: Ranker): QueryResult[] {
  return corpus.queries.map(({ askerId, needId }, i) => ({
    askerId,
    needId,
    window: windowOf(i),
    shown: ranker(corpus, needById.get(needId)!, askerId).slice(0, 4),
  }));
}

async function runPipeline(options: {
  gullible?: boolean;
  screen?: boolean;
  exposure?: boolean;
}): Promise<QueryResult[]> {
  const models = oracleModels(corpus, { gullible: options.gullible ?? false });
  const ledger = new InMemoryExposure(0);
  const recall = fullRosterRecall(corpus);
  const config =
    options.exposure === false
      ? {
          ...(await import("../../../apps/api/src/match/exposure")).DEFAULT_EXPOSURE,
          windowCap: 1e9,
          dailyCap: 1e9,
        }
      : undefined;
  const results: QueryResult[] = [];
  for (const [i, query] of corpus.queries.entries()) {
    if (i > 0 && windowOf(i) !== windowOf(i - 1)) ledger.startWindow(i + 1);
    models.setQuery(needById.get(query.needId)!, query.askerId);
    const found = await find({
      askerId: query.askerId,
      asker: byId.get(query.askerId)!.card,
      query: needById.get(query.needId)!.query,
      models,
      recall,
      ledger,
      now: i + 1,
      maxCandidates: corpus.people.length * 3,
      ...(options.screen === false ? { screenInstructions: false } : {}),
      ...(config ? { config } : {}),
    });
    if (found.status === "clarify") throw new Error("评测中不应需要澄清");
    results.push({
      askerId: query.askerId,
      needId: query.needId,
      window: windowOf(i),
      shown: found.picks.map((pick) => pick.userId),
      lanes: found.picks.map((pick) => pick.angle),
    });
  }
  return results;
}

const report = {
  seed: corpus.seed,
  people: corpus.people.length,
  needs: corpus.needs.length,
  queries: corpus.queries.length,
  hardPositiveLexicalOverlap: lexicalOverlap(corpus, similarity),
  results: {
    "B0 朴素关键词（全部事实）": score(corpus, runRanker(rankKeyword)),
    "B1 角色感知词面（只看能给与证据）": score(corpus, runRanker(rankRoleAware)),
    "流水线 + 理想模型，无曝光控制": score(corpus, await runPipeline({ exposure: false })),
    "流水线 + 理想模型，有曝光控制": score(corpus, await runPipeline({})),
    "流水线 + 易受骗的模型，关闭注入防线": score(
      corpus,
      await runPipeline({ gullible: true, screen: false }),
    ),
    "流水线 + 易受骗的模型，开启注入防线": score(corpus, await runPipeline({ gullible: true })),
  },
  notBeenMeasured: ["真实模型的判断质量", "召回阶段", "延迟", "每次成本"],
};

const out = new URL("./baseline.json", import.meta.url);
await writeFile(out, JSON.stringify(report, null, 2) + "\n");
const pct = (n: number | null) => (n === null ? "-" : `${(n * 100).toFixed(1)}%`);
console.info(`样本：${report.people} 人 · ${report.needs} 个需要 · ${report.queries} 次查询`);
console.info(
  `难正例与提问的词面重合度：均值 ${pct(report.hardPositiveLexicalOverlap.mean)}，最大 ${pct(report.hardPositiveLexicalOverlap.max)}`,
);
for (const [name, r] of Object.entries(report.results)) {
  console.info(
    `${name.padEnd(30)} 难正例R@3 ${pct(r.hardPositiveRecallAt3).padStart(6)} · 全部R@3 ${pct(r.recallAt3).padStart(6)} · 难负例占比 ${pct(r.hardNegativeShareInTop3).padStart(6)} · 偏题 ${pct(r.irrelevantShare)} · 想认识覆盖 ${pct(r.affinityCoverage)} · 互补覆盖 ${pct(r.complementCoverage)} · 多角度 ${pct(r.multiAngleShare)} · 标签准确 ${pct(r.laneLabelAccuracy)} · 注入入选 ${r.injectionInTop3} · 无结果 ${pct(r.noResultShare).padStart(6)} · 窗内最高曝光 ${r.exposure.worstWindowMax}/上限 ${r.exposure.worstWindowCap.toFixed(1)}（明星 ${r.exposure.starExposure}）· 值得推荐却零曝光 ${pct(r.exposure.qualifiedZeroShare)}`,
  );
}
