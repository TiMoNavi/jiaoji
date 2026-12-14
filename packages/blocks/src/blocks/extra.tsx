import { dataOf } from "../model";
import { askMeCloud } from "./cloud";
import { DraftMark } from "../parts";
import type { AskMeItem, BlockProps, QuoteItem, StackItem, StatsItem } from "../types";

/*
 * P2 积木的渲染。版式借鉴 shadcn ui kit 的 stats / faqs / feature-sections / testimonials 区块，
 * 样式在 styles.css 里按“文档式”重写（没有卡片和边框）。
 */

/** 数据卡：一排大数字（Georgia）+ 说明 + 口径，数字之间用细线分隔。≤4 个排一行，更多排两行 */
export function Stats({ section, ctx }: BlockProps) {
  const items = section.facts.map((f) => ({ f, d: dataOf<StatsItem>(f) }));
  return (
    <ul className="jp-statstrip" data-n={Math.min(items.length, 4)}>
      {items.map(({ f, d }) => (
        <li key={f.id} className="jp-statcell">
          <p className="jp-statcell-value">
            {d.value}
            <DraftMark show={ctx.ownerView && f.status === "draft"} />
          </p>
          <p className="jp-statcell-label">{d.label}</p>
          {d.basis ? <p className="jp-statcell-basis">{d.basis}</p> : null}
        </li>
      ))}
    </ul>
  );
}

/** 可以问我：每条是一个可以直接开口的问题，前面是 Georgia 大序号，下面一行小字是提示 */
export function AskMe({ section, ctx, variant, auto }: BlockProps) {
  // 版式里写了 cloud，或者没指定变体而数据正好适合（3–5 条、每条都有短名）时，排成词块
  if (variant === "cloud" || auto) {
    const cloud = askMeCloud(section, ctx.ownerView);
    if (cloud) return cloud;
  }
  return (
    <ol className={`jp-ask jp-ask-${variant}`}>
      {section.facts.map((f, i) => {
        const d = dataOf<AskMeItem>(f);
        return (
          <li key={f.id} className="jp-ask-item">
            <span className="jp-ask-no" aria-hidden="true">
              {String(i + 1).padStart(2, "0")}
            </span>
            <div>
              <p className="jp-ask-q">
                {d.question}
                <DraftMark show={ctx.ownerView && f.status === "draft"} />
              </p>
              {d.hint ? <p className="jp-ask-hint">{d.hint}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const LEVEL_LABEL: Record<string, string> = { learning: "在学", working: "在用", strong: "擅长" };
const LEVEL_DOTS: Record<string, number> = { learning: 1, working: 2, strong: 3 };

/** 技能与工具：左边类别名，右边一排标签；有熟练度时标签后面带三档小圆点 */
export function Stack({ section, ctx }: BlockProps) {
  return (
    <dl className="jp-stack">
      {section.facts.map((f) => {
        const d = dataOf<StackItem>(f);
        return (
          <div key={f.id} className="jp-stack-row">
            <dt>
              {d.group}
              <DraftMark show={ctx.ownerView && f.status === "draft"} />
            </dt>
            <dd>
              <ul className="jp-tags">
                {d.items.map((it, i) => (
                  <li key={`${it.name}-${i}`} title={it.level ? LEVEL_LABEL[it.level] : undefined}>
                    {it.name}
                    {it.level ? (
                      <span className="jp-level" aria-label={LEVEL_LABEL[it.level]}>
                        {[0, 1, 2].map((k) => (
                          <i key={k} data-on={k < LEVEL_DOTS[it.level!]! ? "1" : "0"} />
                        ))}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** 引言：居中的 Georgia 斜体大字 + 两侧闪点；plain 是左侧一条细线的朴素引文 */
export function Quote({ section, variant }: BlockProps) {
  return (
    <div className={`jp-quotes jp-quotes-${variant}`}>
      {section.facts.map((f) => {
        const d = dataOf<QuoteItem>(f);
        return (
          <figure key={f.id} className="jp-quote">
            <blockquote>{d.text}</blockquote>
            {d.by || d.source ? (
              <figcaption>— {[d.by, d.source].filter(Boolean).join(" · ")}</figcaption>
            ) : null}
          </figure>
        );
      })}
    </div>
  );
}
