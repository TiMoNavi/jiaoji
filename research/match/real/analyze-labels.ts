/**
 * 标注的汇总、flash 与 v4-pro 的一致性、人工抽检样例（PLAN.md 第 3.2 节）。任务 41。
 *
 * 运行：
 *   MATCH_LOCAL_DIR=<路径> HACKATHON_DATA_DIR=<数据目录> pnpm exec tsx research/match/real/analyze-labels.ts [--samples]
 *
 * 聚合数字写入 labels-summary.json（只含聚合，可入库时再决定）；
 * 抽检样例只打印到终端，不写文件。
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomSource } from "../data";
import { localDir } from "./llm";
import { loadReal } from "./load";
import { readLabels, readNeeds } from "./label";

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

const needs = await readNeeds();
const flash = await readLabels("flash");
const pro = await readLabels("pro");
const kindOf = new Map(needs.map((n) => [n.id, n.kind]));

// ───────── 汇总 ─────────
const summary: Record<string, unknown> = {};
const byKind = new Map<string, string[]>();
for (const id of Object.keys(flash)) {
  const kind = kindOf.get(id)!;
  byKind.set(kind, [...(byKind.get(kind) ?? []), id]);
}
let invalid = 0;
let positives = 0;
let total = 0;
for (const labels of Object.values(flash)) {
  for (const label of Object.values(labels)) {
    total += 1;
    if (label.raw >= 1) positives += 1;
    if (label.raw >= 1 && !label.quoteOk) invalid += 1;
  }
}
const kinds = Object.fromEntries(
  [...byKind].map(([kind, ids]) => {
    const counts = ids.map((id) => Object.values(flash[id]!).filter((l) => l.score >= 2).length);
    const strong = ids.map((id) => Object.values(flash[id]!).filter((l) => l.score === 3).length);
    return [
      kind,
      {
        needs: ids.length,
        有人满足占比: counts.filter((c) => c > 0).length / ids.length,
        满足人数中位数: counts.toSorted((a, b) => a - b)[Math.floor(counts.length / 2)],
        满足人数均值: mean(counts),
        满分人数均值: mean(strong),
        无人满足的需求数: counts.filter((c) => c === 0).length,
      },
    ];
  }),
);
summary["flash"] = {
  标注需求数: Object.keys(flash).length,
  判断总数: total,
  分数大于0: positives,
  原句无效而作废: invalid,
  原句无效率: positives ? invalid / positives : 0,
  kinds,
};

// ───────── 一致性（flash 对 v4-pro） ─────────
const common = Object.keys(pro).filter((id) => flash[id]);
if (common.length > 0) {
  let n = 0;
  let within1 = 0;
  let exact = 0;
  let binAgree = 0;
  const confusion = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  for (const id of common) {
    for (const [person, p] of Object.entries(pro[id]!)) {
      const f = flash[id]![person];
      if (!f) continue;
      n += 1;
      if (Math.abs(f.score - p.score) <= 1) within1 += 1;
      if (f.score === p.score) exact += 1;
      if (f.score >= 2 === p.score >= 2) binAgree += 1;
      confusion[f.score]![p.score]! += 1;
    }
  }
  // 以 pro 为准的“≥2”集合里，flash 找回了多少；以及 flash 多报了多少
  let proPos = 0;
  let proPosFound = 0;
  let flashPos = 0;
  let flashPosOk = 0;
  for (const id of common) {
    for (const [person, p] of Object.entries(pro[id]!)) {
      const f = flash[id]![person]!;
      if (p.score >= 2) {
        proPos += 1;
        if (f.score >= 2) proPosFound += 1;
      }
      if (f.score >= 2) {
        flashPos += 1;
        if (p.score >= 2) flashPosOk += 1;
      }
    }
  }
  summary["一致性"] = {
    需求数: common.length,
    判断数: n,
    完全一致: exact / n,
    分差不超过1: within1 / n,
    是否至少2分一致: binAgree / n,
    pro判为合格中flash也判合格: proPos ? proPosFound / proPos : null,
    flash判为合格中pro也判合格: flashPos ? flashPosOk / flashPos : null,
    "混淆矩阵（行 flash，列 pro）": confusion,
    pro原句无效率:
      Object.values(pro)
        .flatMap((l) => Object.values(l))
        .filter((l) => l.raw >= 1 && !l.quoteOk).length /
      Math.max(
        1,
        Object.values(pro)
          .flatMap((l) => Object.values(l))
          .filter((l) => l.raw >= 1).length,
      ),
  };
}
await writeFile(join(localDir(), "labels-summary.json"), JSON.stringify(summary, null, 2));
console.info(JSON.stringify(summary, null, 2));

// ───────── 抽检样例（仅终端） ─────────
if (process.argv.includes("--samples")) {
  const { people } = await loadReal();
  const card = new Map(people.map((p) => [p.card.userId, p.card]));
  const rand = randomSource(20261213);
  const pool: { id: string; person: string; score: number }[] = [];
  for (const [id, labels] of Object.entries(flash)) {
    if (kindOf.get(id) === "反推") continue;
    for (const [person, l] of Object.entries(labels)) pool.push({ id, person, score: l.score });
  }
  const pick = (score: number, count: number) =>
    pool
      .filter((x) => x.score === score)
      .toSorted(() => rand() - 0.5)
      .slice(0, count);
  const samples = [...pick(3, 8), ...pick(2, 10), ...pick(1, 6), ...pick(0, 6)];
  const text = new Map(needs.map((n) => [n.id, n.text]));
  for (const [i, s] of samples.entries()) {
    const label = flash[s.id]![s.person]!;
    const facts = card.get(s.person)!.facts;
    const body = facts
      .filter((f) => f.block !== "skills")
      .map((f) => f.text)
      .join(" ｜ ")
      .replace(/\s+/g, " ");
    console.info(
      `\n#${i + 1} [${s.id}] 需求：${text.get(s.id)}\n  评分：${s.score}  原句：${label.quote || "—"}\n  资料节选：${body.slice(0, 260)}`,
    );
  }
}
