import type { ProfileFact as Fact } from "@jiaoji/schema";
import { dataOf } from "../model";
import { DraftMark } from "../parts";
import type { AskMeItem, BlockProps, WordItem } from "../types";

/*
 * 词块拼图（原型 prototypes/ 里的“我擅长的事 / 我的特点 / 这场想认识 / 可以问我”那种）：
 * 左边是栏目标题，右边 8 列 × 3 行的格子里，3–5 个无边框的淡紫方块拼在一起，第一个词最大。
 *
 * 为什么这样做（和原型的做法不同的地方）：
 * - 排布只和“几个词”有关，不和“哪一组”有关：每种个数 2 套拼法，由积木 ID 决定用哪套；
 *   原型里每一组都手写一份 grid-area，加一组就要加一份 CSS。
 * - 词的个数不靠 Skill 提醒：schema 的 maxFacts = 5，写入时服务端就会拒绝第 6 个；不足 3 个时退成一行标签。
 * - 方块的大小来自词的顺序（第一个最重要），不来自词的长度，也不随机。
 */

/** 每种个数的拼法：每个方块的 grid-area（row-start / col-start / row-end / col-end），格子 8 列 × 3 行 */
export const CLOUD_PATTERNS: Record<number, string[][]> = {
  5: [
    ["1/1/3/3", "1/3/2/7", "2/3/4/5", "1/7/3/9", "2/5/4/7"],
    ["1/1/4/3", "1/3/2/7", "1/7/4/9", "2/3/4/5", "2/5/4/7"],
  ],
  4: [
    ["1/1/3/3", "1/3/2/6", "1/6/4/9", "2/3/4/6"],
    ["1/1/4/3", "1/3/2/9", "2/3/4/6", "2/6/4/9"],
  ],
  3: [
    ["1/1/4/4", "1/4/2/9", "2/4/4/9"],
    ["1/1/2/5", "2/1/4/5", "1/5/4/9"],
  ],
};

export const CLOUD_MIN = 3;
export const CLOUD_MAX = 5;

/** 方块占几格 */
export function cellsOf(area: string): number {
  const [r1, c1, r2, c2] = area.split("/").map(Number) as [number, number, number, number];
  return (r2 - r1) * (c2 - c1);
}

/** 方块占几格 → 字号档位：大块 l、中块 m、小块 s */
function sizeOf(area: string): "l" | "m" | "s" {
  const cells = cellsOf(area);
  return cells >= 6 ? "l" : cells >= 4 ? "m" : "s";
}

function patternFor(n: number, seed: string): string[] | null {
  const options = CLOUD_PATTERNS[n];
  if (!options) return null;
  const parity = [...seed].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % options.length;
  const areas = options[parity];
  // 按面积从大到小分配：第 1 个词永远是最大的方块（Array.sort 是稳定的，面积相同按原顺序）
  return areas ? [...areas].sort((a, b) => cellsOf(b) - cellsOf(a)) : null;
}

export interface CloudWord {
  fact: Fact;
  text: string;
  note?: string;
}

export function Cloud({
  words,
  seed,
  ownerView,
  label,
}: {
  words: CloudWord[];
  seed: string;
  ownerView: boolean;
  label: string;
}) {
  const pattern = patternFor(words.length, seed);
  if (!pattern) return null;
  return (
    <ul className="jp-cloud" data-n={words.length} aria-label={label}>
      {words.map((w, i) => {
        const area = pattern[i]!;
        return (
          <li
            key={w.fact.id}
            className="jp-word"
            data-slot={i}
            data-size={sizeOf(area)}
            style={{ gridArea: area }}
            title={w.note}
          >
            {w.text}
            <DraftMark show={ownerView && w.fact.status === "draft"} />
          </li>
        );
      })}
    </ul>
  );
}

/** 词少于 3 个（或多于 5 个，数据绕过了校验）时，退成一行标签：不硬凑方块 */
export function WordChips({ words }: { words: CloudWord[] }) {
  return (
    <ul className="jp-tags jp-word-chips">
      {words.map((w) => (
        <li key={w.fact.id} title={w.note}>
          {w.text}
        </li>
      ))}
    </ul>
  );
}

export function WordBlock({ section, ctx, variant }: BlockProps) {
  const words: CloudWord[] = section.facts.map((f) => {
    const d = dataOf<WordItem>(f);
    return { fact: f, text: d.word, note: d.note };
  });
  const fits = words.length >= CLOUD_MIN && words.length <= CLOUD_MAX;
  if (variant === "cloud" && fits) {
    return (
      <Cloud words={words} seed={section.node.id} ownerView={ctx.ownerView} label={section.title} />
    );
  }
  return <WordChips words={words} />;
}

/**
 * 可以问我的词块版本：每条话题都有短名（topic）、而且一共 3–5 条时才排成词块。
 * 返回 null 表示不适用，调用方走原来的列表。
 */
export function askMeCloud(section: BlockProps["section"], ownerView: boolean) {
  const items = section.facts.map((f) => ({ f, d: dataOf<AskMeItem>(f) }));
  if (items.length < CLOUD_MIN || items.length > CLOUD_MAX) return null;
  if (!items.every(({ d }) => d.topic)) return null;
  const words: CloudWord[] = items.map(({ f, d }) => ({
    fact: f,
    text: d.topic!,
    note: d.question,
  }));
  return <Cloud words={words} seed={section.node.id} ownerView={ownerView} label={section.title} />;
}
