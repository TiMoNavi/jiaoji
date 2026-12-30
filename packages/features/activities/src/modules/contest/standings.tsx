import {
  contestScoring,
  type ContestConfig,
  type ContestData,
  type ContestResult,
} from "@jiaoji/schema";
export function explanation(config: ContestConfig) {
  const method = contestScoring(config);
  if (method === "manual") return "成绩由主办方录入。仅有比分时不自动判断名次。";
  if (method === "audience") return "按观众票数排名，同票并列。";
  const votes = method === "combined" && config.audience_votes ? "观众票数单独展示。" : "";
  return "按评委平均分排名，同分并列。" + votes;
}

export function resultText(row: ContestResult, config: ContestConfig) {
  const method = contestScoring(config);
  if (method === "audience") return row.votes + " 票";
  if (method === "manual") {
    const fields = [row.scoreline, row.score === null ? "" : row.score + " 分"].filter(Boolean);
    return fields.join(" · ") || (row.rank ? "" : "尚未录入");
  }
  const marks = row.score === null ? ["尚无评分"] : [row.score + " 分", row.judged_by + " 位评委"];
  if (method === "combined" && config.audience_votes) marks.push(row.votes + " 票");
  return marks.join(" · ");
}
function Result({ row, config }: { row: ContestResult; config: ContestConfig }) {
  return (
    <li className="ac-result" data-podium={row.rank !== null && row.rank <= 3}>
      <b>{row.rank ? "第 " + row.rank + " 名" : "未排名"}</b>
      <div>
        <strong>{row.title}</strong>
        <small>{row.by}</small>
      </div>
      <span>{resultText(row, config)}</span>
    </li>
  );
}
export function tracksOf(results: ContestResult[]) {
  const tracks = new Map<string, ContestResult[]>();
  for (const row of results) {
    const rows = tracks.get(row.track) ?? [];
    rows.push(row);
    tracks.set(row.track, rows);
  }
  return [...tracks];
}

export function Standings({ data, config }: { data: ContestData; config: ContestConfig }) {
  const results = data.results ?? [];
  const tracks = tracksOf(results);
  if (!results.length) return <p className="act-hint">暂无名次。</p>;
  return (
    <div className="ac-ranking">
      <p className="act-hint">{explanation(config)}</p>
      {tracks.map(([track, rows]) => (
        <section key={track}>
          {(track || tracks.length > 1) && <h3>{track || "未分赛道"}</h3>}
          <ol className="act-rows">
            {rows.map((row) => (
              <Result key={row.entry_id} row={row} config={config} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
