import type { ContestData, ContestResult } from "@jiaoji/schema";
function Result({ row }: { row: ContestResult }) {
  const marks = row.score === null ? ["尚无评分"] : [row.score + " 分", row.judged_by + " 位评委"];
  if (row.votes > 0) marks.push(row.votes + " 票");
  return (
    <li className="ac-result" data-podium={row.rank !== null && row.rank <= 3}>
      <b>{row.rank ? "第 " + row.rank + " 名" : "未排名"}</b>
      <div>
        <strong>{row.title}</strong>
        <small>{row.by}</small>
      </div>
      <span>{marks.join(" · ")}</span>
    </li>
  );
}
export function Standings({ data }: { data: ContestData }) {
  const results = data.results ?? [];
  const tracks = [...new Set(results.map((row) => row.track))];
  if (!results.length) return <p className="act-hint">暂无作品名次。</p>;
  return (
    <div className="ac-ranking">
      <p className="act-hint">按评委平均分排名，同分并列。观众票数单独展示。</p>
      {tracks.map((track) => (
        <section key={track}>
          {(track || tracks.length > 1) && <h3>{track || "未分赛道"}</h3>}
          <ol className="act-rows">
            {results
              .filter((row) => row.track === track)
              .map((row) => (
                <Result key={row.entry_id} row={row} />
              ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
