import type { ContestData } from "@jiaoji/schema";

export function Standings({ data }: { data: ContestData }) {
  const results = data.results ?? [];
  const tracks = [...new Set(results.map((row) => row.track))];
  return tracks.map((track) => (
    <div key={track}>
      {track && <h3>{track}</h3>}
      <ol className="act-rows">
        {results
          .filter((row) => row.track === track)
          .map((row) => (
            <li key={row.entry_id}>
              <span>
                <b>{row.rank ? `第 ${row.rank} 名` : "未评分"}</b> {row.title}
                <small>（{row.by}）</small>
              </span>
              <span className="act-hint">
                {row.score !== null && `${row.score} 分 · ${row.judged_by} 位评委`}
                {row.votes > 0 && ` · ${row.votes} 票`}
              </span>
            </li>
          ))}
      </ol>
    </div>
  ));
}
