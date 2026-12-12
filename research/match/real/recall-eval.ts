/**
 * 召回评测：同一批需求、同一份标注，比较几种召回方式找回“合格的人”的比例。任务 41。
 *
 * 需求的意图和帮助者描述由真实模型生成（有缓存，每条约 2 千 token）；召回本身不花钱。
 * 指标：取前 K 人时，标注 ≥ 2 分的人被找回的比例（召回率），3 分的人被找回的比例，
 * 以及“全漏”（合格的人一个都没召回）的需求占比。
 *
 * 运行：
 *   MATCH_LOCAL_DIR=<路径> HACKATHON_DATA_DIR=<数据目录> \
 *   pnpm exec tsx --env-file=infra/.env research/match/real/recall-eval.ts
 */
import { writeFile } from "node:fs/promises";
import { Intent } from "../../../apps/api/src/match/types";
import type { Archetype } from "../../../apps/api/src/match/types";
import { RecallIndex, channelsFor, fuse } from "../../../apps/api/src/match/recall";
import { readConcepts } from "./concepts";
import { readLabels, readNeeds } from "./label";
import { mapLimit, usageSummary } from "./llm";
import { loadReal } from "./load";
import { deepseekModels, lexicalRecall } from "./models";

const { people } = await loadReal();
const cards = people.map((p) => p.card);
const ids = cards.map((c) => c.userId);
const concepts = await readConcepts();
const labels = await readLabels("flash");
const needs = (await readNeeds()).filter(
  (n) => labels[n.id] && ["能力", "性格与做事风格", "其他目的"].includes(n.kind),
);
const scoreOf = (needId: string, id: string) => labels[needId]?.[id]?.score ?? 0;

const models = deepseekModels();
interface Prepared {
  id: string;
  kind: string;
  intent: Intent;
  archetypes: Archetype[];
}
const prepared = (
  await mapLimit(needs, 3, async (need): Promise<Prepared | undefined> => {
    try {
      const understood = await models.understand(need.text);
      if (understood.status !== "ok") return undefined;
      const intent = Intent.parse(understood.intent);
      return { id: need.id, kind: need.kind, intent, archetypes: await models.reason(intent) };
    } catch (error) {
      console.info(`${need.id} 跳过：${error instanceof Error ? error.message : error}`);
      return undefined;
    }
  })
).filter((x): x is Prepared => Boolean(x));

const withConcepts = new RecallIndex(cards, concepts);
const plain = new RecallIndex(cards);
const old = lexicalRecall(cards, 200);

const methods: Record<string, (p: Prepared) => Promise<string[]>> = {
  "旧：二元组余弦（轮流取人）": async (p) =>
    (await old.candidates(p.intent, p.archetypes, { askerId: "", exclude: new Set() })).map(
      (x) => x.card.userId,
    ),
  "全文 BM25（整句 + 各类帮助者）": async (p) => {
    const { lists } = channelsFor(plain, p.intent, p.archetypes);
    return [...fuse(lists)].toSorted((a, b) => b[1] - a[1]).map(([id]) => id);
  },
  只用概念匹配: async (p) =>
    withConcepts.conceptMatch(p.archetypes.flatMap((a) => a.concepts)).map((x) => x.id),
  "融合：全文 + 概念匹配": async (p) => {
    const { lists } = channelsFor(withConcepts, p.intent, p.archetypes);
    return [...fuse(lists)].toSorted((a, b) => b[1] - a[1]).map(([id]) => id);
  },
};

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round = (x: number) => Math.round(x * 1000) / 1000;
const report: Record<string, unknown> = { 需求数: prepared.length, 人数: ids.length };
const ks = [20, 40, 60, 80];
for (const [name, run] of Object.entries(methods)) {
  const ranked = new Map<string, string[]>();
  for (const p of prepared) ranked.set(p.id, await run(p));
  const byK: Record<string, unknown> = {};
  for (const k of ks) {
    const rows = prepared.flatMap((p) => {
      const q = ids.filter((id) => scoreOf(p.id, id) >= 2);
      if (q.length === 0) return [];
      const top = new Set(ranked.get(p.id)!.slice(0, k));
      const strong = ids.filter((id) => scoreOf(p.id, id) === 3);
      return [
        {
          kind: p.kind,
          recall: q.filter((id) => top.has(id)).length / q.length,
          strong: strong.length
            ? strong.filter((id) => top.has(id)).length / strong.length
            : undefined,
          miss: q.some((id) => top.has(id)) ? 0 : 1,
        },
      ];
    });
    byK[`前 ${k} 人`] = {
      合格的人召回率: round(mean(rows.map((r) => r.recall))),
      三分的人召回率: round(mean(rows.flatMap((r) => (r.strong === undefined ? [] : [r.strong])))),
      合格的人全漏的需求占比: round(mean(rows.map((r) => r.miss))),
      分类型召回率: Object.fromEntries(
        ["能力", "性格与做事风格", "其他目的"].map((kind) => [
          kind,
          round(mean(rows.filter((r) => r.kind === kind).map((r) => r.recall))),
        ]),
      ),
    };
  }
  report[name] = byK;
}
report["用量"] = usageSummary();
await writeFile(
  new URL("./recall-report.json", import.meta.url),
  JSON.stringify(report, null, 2) + "\n",
);
console.info(JSON.stringify(report, null, 2));
