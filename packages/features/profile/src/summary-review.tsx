"use client";

import type { useSummaries } from "./use-summaries";
import "./summary-review.css";

type Props = { review: ReturnType<typeof useSummaries>; busy: boolean };

function Options({ review, busy }: Props) {
  const { current, confirmed, choose, count } = review;
  if (!current || current.error || current.loading) return null;
  const missing = count - current.items.length;
  return (
    <>
      <p role="status">
        已勾选 {confirmed.length} 条。
        {missing > 0 && "有 " + missing + " 条不适合压缩，沿用原文。"}
      </p>
      <ul>
        {current.items.map(({ item, source, chosen }) => (
          <li key={item.fact_id}>
            <label>
              <input
                type="checkbox"
                disabled={busy}
                checked={chosen}
                onChange={(event) => choose(item.fact_id, event.target.checked)}
              />
              <span>
                <strong>{item.text}</strong>
                <small>原文</small>
                <span className="pp-original">{source}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </>
  );
}

export function SummaryReview({ review, busy }: Props) {
  const { count, current, write, reset } = review;
  if (!count) return null;
  const retry = !current || !!current.error;
  return (
    <section className="pp-summaries" aria-label="发布前核对卡片短句">
      <header>
        <strong>发布前核对卡片短句</strong>
        <button type="button" disabled={busy} onClick={retry ? write : reset}>
          {!current ? "让 AI 提炼短句" : current.error ? "重新起草" : "全部用原文"}
        </button>
      </header>
      <p>
        共 {count} 条经历，每句最多 20 字。只在本次发布的卡片上使用勾选的短句，完整画像保留原文。
      </p>
      {current?.loading && <p role="status">正在起草… 不用等，也可以按原文发布。</p>}
      {current?.error && <p role="alert">{current.error} 未勾选的经历会沿用原文。</p>}
      <Options review={review} busy={busy} />
    </section>
  );
}
