import type { ProfileFact as Fact } from "@jiaoji/schema";
import type { Section } from "../model";
import { DEFAULT_COMPOSITION, type CompositionConfig, type ReportIssue } from "./settings";

type Entry = { section: Section; fact: Fact };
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

function owners<K>(map: Map<K, Entry[]>, key: K, entry: Entry) {
  const list = map.get(key);
  if (list) list.push(entry);
  else map.set(key, [entry]);
}

function matchesText(
  left: Entry,
  right: Entry,
  wordBlocks: Set<string>,
  config: CompositionConfig,
) {
  const short = wordBlocks.has(left.section.node.type);
  if (short !== wordBlocks.has(right.section.node.type)) return false; // 词和长文本不比
  return short
    ? wordsSimilar(left.fact.text, right.fact.text, config.similarity.wordContainMin)
    : similar(left.fact.text, right.fact.text, config.similarity);
}

// 4. 近似重复的文本（跨栏目、跨积木）
export function checkDuplicateText(
  entries: Entry[],
  config: CompositionConfig,
  report: ReportIssue,
) {
  const wordBlocks = new Set(config.wordBlocks);
  const skipText = new Set(config.skipTextBlocks);
  const textual = entries.filter((e) => !skipText.has(e.section.node.type));
  const seen = new Set<string>();
  for (let i = 0; i < textual.length; i++) {
    for (let j = i + 1; j < textual.length; j++) {
      const a = textual[i]!;
      const b = textual[j]!;
      if (a.fact.id === b.fact.id) continue;
      if (!matchesText(a, b, wordBlocks, config)) continue;
      const key = [a.fact.id, b.fact.id].sort().join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      report({
        rule: "dup-text",
        severity: "warn",
        message: `“${a.fact.text.slice(0, 20)}”和“${b.fact.text.slice(0, 20)}”说的是同一件事（${a.section.node.type} / ${b.section.node.type}）`,
        blockIds: [a.section.node.id, b.section.node.id],
        factIds: [a.fact.id, b.fact.id],
        keep: rank(a.fact) >= rank(b.fact) ? a.fact.id : b.fact.id,
      });
    }
  }
}

// 5. 同一张图、同一个链接只出现一次
export function checkDuplicateMedia(entries: Entry[], report: ReportIssue) {
  const images = new Map<string, Entry[]>();
  const links = new Map<string, Entry[]>();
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
      report({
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
}
