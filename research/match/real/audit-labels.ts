/**
 * 标注复核：对“全场合格（flash 标注 ≥ 2 分）的人 ≤ 3”的需求，用 deepseek-v4-pro 把这些人再标一遍，
 * 看 flash 的“合格”有多少站得住。这类需求合格的人少，标错一个对指标影响最大。任务 41。
 * 只对这些人调用（约 22 对），花费很小；结果写入 labels-audit.json（私有）。
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { labelNeed, readLabels, readNeeds } from "./label";
import { localDir, mapLimit, usageSummary } from "./llm";
import { loadReal } from "./load";

const { people } = await loadReal();
const byId = new Map(people.map((p) => [p.card.userId, p.card]));
const labels = await readLabels("flash");
const needs = new Map((await readNeeds()).map((n) => [n.id, n]));

const out: Record<string, Record<string, { flash: number; pro: number }>> = {};
let pairs = 0;
let confirmed = 0;
let lowered = 0;
let diffs = 0;
const todo = Object.entries(labels).filter(([, rows]) => {
  const n = Object.values(rows).filter((l) => l.score >= 2).length;
  return n > 0 && n <= 3;
});
await mapLimit(todo, 4, async ([needId, rows]) => {
  const qualified = Object.entries(rows).filter(([, l]) => l.score >= 2);
  const cards = qualified.map(([id]) => byId.get(id)!);
  const pro = await labelNeed("deepseek-v4-pro", needs.get(needId)!, cards, 99);
  out[needId] = {};
  for (const [id, l] of qualified) {
    const p = pro[id]!.score;
    out[needId]![id] = { flash: l.score, pro: p };
    pairs += 1;
    if (p >= 2) confirmed += 1;
    if (p < l.score) lowered += 1;
    if (Math.abs(p - l.score) >= 2) diffs += 1;
  }
});
await writeFile(join(localDir(), "labels-audit.json"), JSON.stringify(out));
console.info(
  JSON.stringify(
    {
      复核的需求数: Object.keys(out).length,
      复核的对数: pairs,
      pro也判合格: confirmed,
      pro也判合格的占比: Math.round((confirmed / pairs) * 1000) / 1000,
      pro判得更低: lowered,
      分差达到2分以上: diffs,
      用量: usageSummary().total,
    },
    null,
    2,
  ),
);
console.info(
  "逐条（flash→pro）：",
  Object.entries(out)
    .map(
      ([k, v]) =>
        `${k}:${Object.values(v)
          .map((x) => `${x.flash}→${x.pro}`)
          .join(",")}`,
    )
    .join("  "),
);
