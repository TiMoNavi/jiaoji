import { contestScoring, type ContestConfig, type ContestResult } from "@jiaoji/schema";
import type { BlockProps, Contest } from "../../activity-types";
import { Scene } from "../../outcomes/scene";
import { explanation, tracksOf } from "./standings";
import { Trophy } from "./trophy";
import "./ceremony.css";

type RowProps = { row: ContestResult; config: ContestConfig; tied: boolean };

function marks(row: ContestResult, config: ContestConfig) {
  const method = contestScoring(config);
  const notes: string[] = [];
  if (row.by) notes.push(row.by);
  if (method === "audience") return { value: row.votes, unit: "票", notes };
  if (method === "manual") {
    if (row.scoreline) {
      if (row.score !== null) notes.push(row.score + " 分");
      return { value: row.scoreline, unit: "", notes };
    }
    if (row.score === null)
      return { value: row.rank === null ? "尚未录入" : null, unit: "", notes };
  } else {
    if (row.judged_by > 0) notes.push(row.judged_by + " 位评委");
    if (method === "combined" && config.audience_votes) notes.push(row.votes + " 票");
    if (row.score === null) return { value: "尚无评分", unit: "", notes };
  }
  return { value: row.score, unit: "分", notes };
}

function Medal({ row, tied }: Pick<RowProps, "row" | "tied">) {
  const rank = row.rank;
  if (rank === null) return <span className="jr-unranked">未排名</span>;
  return (
    <div className="jr-rank">
      <span
        aria-label={"第 " + rank + " 名"}
        role="img"
        data-medal={rank >= 1 && rank <= 3 ? rank : undefined}
      >
        {rank}
      </span>
      {tied && <small>并列</small>}
    </div>
  );
}

function Placed({ row, config, tied }: RowProps) {
  const { value, unit, notes } = marks(row, config);
  return (
    <li data-champion={row.rank === 1}>
      <Medal row={row} tied={tied} />
      <div>
        <strong className="jr-entry">{row.title}</strong>
        <div className="jr-by">
          {notes.map((label, index) => (
            <span key={index}>{label}</span>
          ))}
        </div>
      </div>
      {value !== null && (
        <strong className="jr-score" data-numeric={typeof value === "number"}>
          {value}
          {unit && <small> {unit}</small>}
        </strong>
      )}
    </li>
  );
}

function Track({ rows, config }: { rows: ContestResult[]; config: ContestConfig }) {
  const counts = new Map<number, number>();
  for (const { rank } of rows) if (rank !== null) counts.set(rank, (counts.get(rank) ?? 0) + 1);
  return (
    <ol className="jr-places">
      {rows.map((row) => (
        <Placed
          key={row.entry_id}
          row={row}
          config={config}
          tied={row.rank !== null && (counts.get(row.rank) ?? 0) > 1}
        />
      ))}
    </ol>
  );
}

export function Ceremony({ activity, timeZone, code }: BlockProps<Contest>) {
  const { data, config } = activity;
  const time = data.published_at;
  if (!time || !data.results?.length || !Number.isFinite(Date.parse(time))) return null;
  const publication = new Date(time).toLocaleString("zh-CN", {
    timeZone,
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const tracks = tracksOf(data.results);
  return (
    <Scene
      art={<Trophy />}
      palette="lilac"
      title="名次公布"
      code={code}
      note={
        <>
          <time dateTime={time}>{publication}</time> 公布
        </>
      }
    >
      <h3 className="jr-heading">{activity.title}</h3>
      <p className="jr-help">{explanation(config)}</p>
      {tracks.map(([track, rows]) => (
        <section key={track} className="jr-track">
          {(track || tracks.length > 1) && <h4>{track || "未分赛道"}</h4>}
          <Track rows={rows} config={config} />
        </section>
      ))}
    </Scene>
  );
}
