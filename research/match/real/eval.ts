/**
 * 真实数据 + 真实标注的评测（PLAN.md 第 3、4 节，缩小规模）。任务 41。
 *
 * 默认（免费，不调模型）：
 *   A. 基线 B0 / B1 对标注：满足率、前 4 名精度、最高分差距；
 *   B. 限流回放：把标注当作“模型判断”，放进 selectPicks，比较无限流与固定限流。
 * --pipeline N（花钱）：
 *   C. 对 N 条需求跑真实流水线（deepseek-v4-pro 理解与推理 + deepseek-flash 评估），
 *      用同一份标注打分，并单独报告召回阶段的召回率。
 *
 * 运行：
 *   MATCH_LOCAL_DIR=<路径> HACKATHON_DATA_DIR=<数据目录> \
 *   pnpm exec tsx --env-file=infra/.env research/match/real/eval.ts [--pipeline 20]
 * 聚合结果写入 eval-report.json（只有聚合数字）；逐条结果和思考内容只留在 .local/。
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_EXPOSURE, InMemoryExposure } from "../../../apps/api/src/match/exposure";
import type { ExposureConfig } from "../../../apps/api/src/match/exposure";
import { find } from "../../../apps/api/src/match/pipeline";
import { selectPicks } from "../../../apps/api/src/match/score";
import type { Archetype, MatchCard, Verified } from "../../../apps/api/src/match/types";
import { randomSource } from "../data";
import { similarity } from "../v2/baseline";
import { readLabels, readNeeds } from "./label";
import { localDir, usageSummary } from "./llm";
import { loadReal } from "./load";
import { RecallIndex, hybridRecall } from "../../../apps/api/src/match/recall";
import type { Recall } from "../../../apps/api/src/match/pipeline";
import { readConcepts } from "./concepts";
import { deepseekModels } from "./models";

const { people } = await loadReal();
const cards = people.map((p) => p.card);
const ids = cards.map((c) => c.userId);
const needs = (await readNeeds()).filter((n) =>
  ["能力", "性格与做事风格", "其他目的"].includes(n.kind),
);
const labels = await readLabels("flash");
const labelled = needs.filter((n) => labels[n.id]);
const scoreOf = (needId: string, userId: string) => labels[needId]?.[userId]?.score ?? 0;
const qualifiedOf = (needId: string) => ids.filter((id) => scoreOf(needId, id) >= 2);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

interface Row {
  needId: string;
  kind: string;
  picks: string[];
}

/** 一组（需求 → 推荐名单）对标注的指标 */
function rankingMetrics(rows: Row[]) {
  const solvable = rows.filter((r) => qualifiedOf(r.needId).length > 0);
  const unsolvable = rows.filter((r) => qualifiedOf(r.needId).length === 0);
  const best = (r: Row) => Math.max(0, ...r.picks.map((id) => scoreOf(r.needId, id)));
  const allBest = (r: Row) => Math.max(0, ...ids.map((id) => scoreOf(r.needId, id)));
  const strongNeeds = solvable.filter((r) => allBest(r) === 3);
  return {
    需求数: rows.length,
    有人满足的需求数: solvable.length,
    满足率: round(mean(solvable.map((r) => (best(r) >= 2 ? 1 : 0)))),
    前4名精度: round(
      mean(
        solvable.map((r) =>
          r.picks.length
            ? r.picks.filter((id) => scoreOf(r.needId, id) >= 2).length / r.picks.length
            : 0,
        ),
      ),
    ),
    前4名平均分: round(mean(solvable.map((r) => mean(r.picks.map((id) => scoreOf(r.needId, id)))))),
    最高分与全场最高分之差: round(mean(solvable.map((r) => allBest(r) - best(r)))),
    全场有3分的需求里_前4名含3分的占比: round(
      mean(strongNeeds.map((r) => (best(r) === 3 ? 1 : 0))),
    ),
    无人满足的需求数: unsolvable.length,
    无人满足时仍推出至少一人的占比: unsolvable.length
      ? round(mean(unsolvable.map((r) => (r.picks.length > 0 ? 1 : 0))))
      : null,
  };
}

const report: Record<string, unknown> = {
  标注: { 需求数: labelled.length, 人数: ids.length },
};

// ───────── A. 基线 ─────────
const rand = randomSource(20261214);
const askerOf = () => ids[Math.floor(rand() * ids.length)]!;
const facts = (card: MatchCard, roles: readonly string[] | null) =>
  card.facts
    .filter((f) => !roles || roles.includes(f.role))
    .map((f) => f.text)
    .join(" ");
const baseline = (roles: readonly string[] | null) =>
  labelled.map((n): Row => {
    const asker = askerOf();
    const top = cards
      .filter((c) => c.userId !== asker)
      .map((c) => ({ id: c.userId, s: similarity(n.text, facts(c, roles)) }))
      .toSorted((a, b) => b.s - a.s || (a.id < b.id ? -1 : 1))
      .slice(0, 4)
      .map((x) => x.id);
    return { needId: n.id, kind: n.kind, picks: top };
  });
const byKind = (rows: Row[]) =>
  Object.fromEntries(
    ["能力", "性格与做事风格", "其他目的"].map((k) => [
      k,
      rankingMetrics(rows.filter((r) => r.kind === k)),
    ]),
  );
const b0 = baseline(null);
const b1 = baseline(["offer", "evidence"]);
report["A_基线"] = {
  "B0 全部事实的词面重合": { 总体: rankingMetrics(b0), 分类型: byKind(b0) },
  "B1 只看能给与证据": { 总体: rankingMetrics(b1), 分类型: byKind(b1) },
};

// ───────── B. 限流回放（把标注当作模型判断） ─────────
/** 回放只测限流：把标注当作模型判断，放进单角度（一条必须项）的选人里 */
const REPLAY_ANGLE: Archetype = {
  id: "A",
  label: "满足需求",
  description: "",
  concepts: [],
  criteria: [{ id: "c1", text: "满足需求", importance: "must" }],
};
function verifiedFromLabel(needId: string, userId: string): Verified {
  const s = scoreOf(needId, userId);
  const dim = (level: number) => ({ level, facts: [], askerFacts: [], claim: "", quote: "" });
  return {
    candidate: userId,
    reasoning: "",
    fits: [{ criterion: "c1", ...dim(s) }],
    credibility: dim(s),
    opener: "",
    archetype: "A",
    claims: { total: 0, passed: 0 },
  };
}
function replay(rounds: number, config: ExposureConfig, seed: number) {
  const rnd = randomSource(seed);
  const ledger = new InMemoryExposure(0);
  const queries = Array.from({ length: rounds }, () => labelled).flat();
  const perWindow = 30;
  const shown = new Map<string, number>();
  const windowMax: number[] = [];
  let win = new Map<string, number>();
  const outcomes: { best: number; allBest: number; picked: number }[] = [];
  for (const [i, n] of queries.entries()) {
    if (i > 0 && i % perWindow === 0) {
      windowMax.push(Math.max(0, ...win.values()));
      win = new Map();
      ledger.startWindow(i + 1);
    }
    const asker = ids[Math.floor(rnd() * ids.length)]!;
    const candidates = ids
      .filter((id) => id !== asker && scoreOf(n.id, id) >= 2)
      .map((id) => verifiedFromLabel(n.id, id));
    const { picks } = selectPicks(candidates, {
      angles: [REPLAY_ANGLE],
      state: ledger,
      config,
      random: rnd,
    });
    ledger.recordExposure(
      picks.map((p) => p.userId),
      i + 1,
    );
    for (const p of picks) {
      shown.set(p.userId, (shown.get(p.userId) ?? 0) + 1);
      win.set(p.userId, (win.get(p.userId) ?? 0) + 1);
    }
    outcomes.push({
      best: Math.max(0, ...picks.map((p) => scoreOf(n.id, p.userId))),
      allBest: Math.max(0, ...ids.filter((id) => id !== asker).map((id) => scoreOf(n.id, id))),
      picked: picks.length,
    });
  }
  windowMax.push(Math.max(0, ...win.values()));
  const counts = ids.map((id) => shown.get(id) ?? 0).toSorted((a, b) => b - a);
  const total = counts.reduce((a, b) => a + b, 0);
  const everQualified = new Set(labelled.flatMap((n) => qualifiedOf(n.id)));
  return {
    查询数: queries.length,
    窗内单人最高曝光: Math.max(...windowMax),
    全程单人最高曝光: counts[0] ?? 0,
    前10pct的人占总曝光: round(
      counts.slice(0, Math.ceil(ids.length / 10)).reduce((a, b) => a + b, 0) / Math.max(1, total),
    ),
    被展示过的人数占比: round(ids.filter((id) => shown.has(id)).length / ids.length),
    合格的人里被展示过的占比: round(
      [...everQualified].filter((id) => shown.has(id)).length / Math.max(1, everQualified.size),
    ),
    平均最高分: round(mean(outcomes.map((o) => o.best))),
    最高分低于全场最高分的查询占比: round(mean(outcomes.map((o) => (o.best < o.allBest ? 1 : 0)))),
    没有任何结果的查询占比: round(mean(outcomes.map((o) => (o.picked === 0 ? 1 : 0)))),
  };
}
const replays: Record<string, unknown> = {};
for (const rounds of [1, 3, 6]) {
  replays[`每条需求问 ${rounds} 次`] = {
    无限流: replay(rounds, { ...DEFAULT_EXPOSURE, windowCap: 1e9, dailyCap: 1e9 }, 11),
    "固定限流（窗口3·全天8）": replay(rounds, DEFAULT_EXPOSURE, 11),
    "只限窗口3（全天不限）": replay(rounds, { ...DEFAULT_EXPOSURE, dailyCap: 1e9 }, 11),
    "窗口3·全天12": replay(rounds, { ...DEFAULT_EXPOSURE, dailyCap: 12 }, 11),
  };
}
report["B_限流回放"] = replays;

// ───────── C. 真实流水线 ─────────
const flag = process.argv.indexOf("--pipeline");
if (flag >= 0) {
  const n = Number(process.argv[flag + 1] ?? 20);
  // 分层抽样：能力、性格、其他目的按比例，再加一条无人满足的需求测“如实说没有”
  const pool = labelled.filter((x) => qualifiedOf(x.id).length > 0);
  const none = labelled.filter((x) => qualifiedOf(x.id).length === 0).slice(0, 2);
  const want = {
    能力: Math.round(n * 0.5),
    性格与做事风格: Math.round(n * 0.3),
    其他目的: Math.round(n * 0.2),
  } as Record<string, number>;
  const chosen = [
    ...Object.entries(want).flatMap(([kind, count]) => {
      const list = pool.filter((x) => x.kind === kind);
      const step = Math.max(1, Math.floor(list.length / Math.max(1, count)));
      return Array.from({ length: Math.min(count, list.length) }, (_, i) => list[i * step]!);
    }),
    ...none,
  ];
  // 之前因网络中断失败、不再重试的需求（逗号分隔），避免反复卡住
  const skip = new Set((process.env.SKIP_NEEDS ?? "").split(",").filter(Boolean));
  for (const id of skip) chosen.splice(0, chosen.length, ...chosen.filter((c) => c.id !== id));
  const models = deepseekModels();
  const RECALL_LIMIT = Number(process.env.RECALL_LIMIT ?? 60);
  const hybrid = hybridRecall(cards, new RecallIndex(cards, await readConcepts()), {
    limit: RECALL_LIMIT,
  });
  const recall: Recall & { last: { ids: string[] } } = {
    last: { ids: [] },
    async candidates(intent, archetypes, context) {
      const out = await hybrid.candidates(intent, archetypes, context);
      recall.last.ids = out.map((x) => x.card.userId);
      return out;
    },
  };
  const ledger = new InMemoryExposure(0);
  const rows: Row[] = [];
  const recallRows: number[] = [];
  const claims = { total: 0, passed: 0 };
  let clarified = 0;
  let notSolved = 0;
  let failed = 0;
  const detail: unknown[] = [];
  for (const [i, need] of chosen.entries()) {
    try {
      const askerId = ids[(i * 37) % ids.length]!;
      const result = await find({
        askerId,
        query: need.text,
        models,
        recall,
        ledger,
        now: i + 1,
        maxCandidates: RECALL_LIMIT,
        random: rand,
      });
      if (result.status === "clarify") {
        clarified += 1;
        rows.push({ needId: need.id, kind: need.kind, picks: [] });
        continue;
      }
      claims.total += result.metrics.claims.total;
      claims.passed += result.metrics.claims.passed;
      if (!result.solved) notSolved += 1;
      rows.push({ needId: need.id, kind: need.kind, picks: result.picks.map((p) => p.userId) });
      const q = qualifiedOf(need.id);
      if (q.length)
        recallRows.push(q.filter((id) => recall.last.ids.includes(id)).length / q.length);
      detail.push({
        需求: need.id,
        类型: need.kind,
        意图: result.intent,
        召回数: result.metrics.candidates,
        推荐: result.picks.map((p) => ({
          人: p.userId,
          标注分: scoreOf(need.id, p.userId),
          得分: round(p.score),
        })),
      });
      console.info(
        `${need.id} ${need.kind} · 推荐 ${result.picks.length} 人 · 标注分 ${result.picks.map((p) => scoreOf(need.id, p.userId)).join("/")} · solved=${result.solved}`,
      );
    } catch (error) {
      failed += 1;
      console.info(`${need.id} 失败：${error instanceof Error ? error.message : error}`);
    }
  }
  report["C_真实流水线"] = {
    抽样需求数: chosen.length,
    追问数: clarified,
    调用失败数: failed,
    返回solved为false的需求数: notSolved,
    ...rankingMetrics(rows),
    分类型: byKind(rows),
    召回阶段召回率_合格的人被召回的占比: round(mean(recallRows)),
    声明总数: claims.total,
    校验通过率: claims.total ? round(claims.passed / claims.total) : null,
  };
  // 同一批需求的基线，作公平对比
  // 只和流水线成功跑完的需求比
  const sameIds = new Set(rows.map((r) => r.needId));
  report["C_同一批需求的基线"] = {
    B0: rankingMetrics(b0.filter((r) => sameIds.has(r.needId))),
    B1: rankingMetrics(b1.filter((r) => sameIds.has(r.needId))),
  };
  await writeFile(join(localDir(), "pipeline-detail.json"), JSON.stringify(detail, null, 2));
  report["用量"] = usageSummary();
}

await writeFile(
  new URL("./eval-report.json", import.meta.url),
  JSON.stringify(report, null, 2) + "\n",
);
console.info(JSON.stringify(report, null, 2));
