import { Markdown } from "../../markdown";
import type { AmberCloud, AmberData } from "../types";
import { AmberIcon, Draft, Facts, Section } from "./elements";
export function Stack({ data }: { data: AmberData }) {
  const s = data.stack;
  if (!s) return null;
  return (
    <Section id="stack" draft={data.drafts?.["stack"]} title={s.title}>
      <Facts entries={s.rows} className="bio-facts" />
    </Section>
  );
}

export function TextBlocks({ data }: { data: AmberData }) {
  return (
    <>
      {(data.text ?? []).map((t) => (
        <section key={t.id} id={t.id} className="section text-block" aria-label={t.title}>
          {t.title ? (
            <div className="section-heading">
              <h2 className="heading-with-icon" id={`${t.id}-heading`}>
                <span>{t.title}</span>
              </h2>
              <Draft n={data.drafts?.[t.id]} />
            </div>
          ) : null}
          <Markdown source={t.markdown} />
        </section>
      ))}
    </>
  );
}

/* ------------------------------------ 词块（原型新增） ------------------------------------ */

const PATTERNS: Record<number, string[]> = {
  5: ["product", "design", "engineering", "operations"],
  4: ["person", "people", "topics", "research"],
  3: ["trio"],
};

/** 按词的个数和积木 ID 选一套拼法：同一个积木永远是同一套，不随机 */
export function cloudPattern(count: number, seed: string): string | null {
  const options = PATTERNS[count];
  if (!options) return null;
  const sum = [...seed].reduce((n, ch) => n + ch.charCodeAt(0), 0);
  return options[sum % options.length]!;
}

export function Cloud({ cloud, anchor = cloud.id }: { cloud: AmberCloud; anchor?: string }) {
  const words = cloud.words.slice(0, 5);
  const pattern = cloudPattern(words.length, cloud.id);
  if (!pattern) return null;
  return (
    <section className="cloud-block cloud-sample" id={anchor} aria-labelledby={`${anchor}-heading`}>
      <h2 id={`${anchor}-heading`}>
        <AmberIcon name={cloud.icon} />
        {cloud.title}
        <Draft n={cloud.draft} />
      </h2>
      <ul className={`word-cloud mosaic-${pattern}`} aria-label={cloud.label}>
        {words.map((w, i) => (
          <li key={`${w.text}-${i}`} className={`tile tile-${"abcde"[i]}`} title={w.note}>
            {w.text}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 词少于 3 个时不硬凑方块：退成模板里的标签行 */
export function CloudFallback({
  cloud,
  anchor = cloud.id,
}: {
  cloud: AmberCloud;
  anchor?: string;
}) {
  return (
    <Section id={anchor} title={cloud.title} icon={cloud.icon}>
      <ul className="tags">
        {cloud.words.map((w, i) => (
          <li key={`${w.text}-${i}`} title={w.note}>
            {w.text}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function Clouds({ data, min }: { data: AmberData; min: number }) {
  return (
    <>
      {(data.clouds ?? []).map((c) =>
        c.words.length >= min ? (
          <Cloud key={c.id} cloud={c} />
        ) : (
          <CloudFallback key={c.id} cloud={c} />
        ),
      )}
    </>
  );
}

/* ------------------------------ 一句话 / 一些数字（原型新增） ------------------------------ */

export function Quote({ data }: { data: AmberData }) {
  const q = data.quote;
  if (!q) return null;
  return (
    <section className="section block" id="quote">
      <div className="heading">
        <span className="ico">❝</span>
        <h2>{q.title}</h2>
        {q.subtitle ? <em>{q.subtitle}</em> : null}
        <Draft n={data.drafts?.["quote"]} />
      </div>
      <blockquote className="quote">
        “{q.text}”{q.by ? <small>{q.by}</small> : null}
      </blockquote>
    </section>
  );
}

export function Stats({ data, anchor }: { data: AmberData; anchor?: string }) {
  const s = data.stats;
  if (!s) return null;
  return (
    <section className="section block" id={anchor ?? "stats"}>
      <div className="heading">
        <span className="ico">⌁</span>
        <h2>{s.title}</h2>
        {s.subtitle ? <em>{s.subtitle}</em> : null}
        <Draft n={data.drafts?.["stats"]} />
      </div>
      <div className="stats">
        {s.items.map((item, i) => (
          <div className="stat" key={`${item.value}-${i}`}>
            <b>{item.value}</b>
            <span>{item.label}</span>
            {item.basis ? <span className="stat-basis">{item.basis}</span> : null}
          </div>
        ))}
      </div>
    </section>
  );
}
