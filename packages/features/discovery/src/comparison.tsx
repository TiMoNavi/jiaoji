import type { CompareTable, PersonDetail } from "@jiaoji/schema";

import { Identity, Reason, type PeopleActions } from "./person-summary";

const LEVEL_MARK = ["✗", "△", "○", "✓"] as const;
const LEVEL_TEXT = ["没写到", "只沾边或自述", "写了内容", "具体、可核对"] as const;
export const IMPORTANCE_TEXT = { must: "必须", important: "重要", nice: "加分" } as const;

function Coverage({ detail }: { detail: PersonDetail }) {
  if (!detail.coverage?.length) return null;
  return (
    <section className="pp-block" aria-label="对照你的要求">
      <h3>对照你要的几点</h3>
      <ul className="pp-cover">
        {detail.coverage.map((item) => (
          <li key={item.text}>
            <span aria-hidden className="pp-level">
              {LEVEL_MARK[item.level]}
            </span>
            <span className="sr-only">{LEVEL_TEXT[item.level]}：</span>
            {item.text}
            <span className="pp-small"> · {IMPORTANCE_TEXT[item.importance]}</span>
            {item.quote && <div className="pp-small">「{item.quote}」</div>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Explanation({ detail }: { detail: PersonDetail }) {
  const { brief } = detail;
  return (brief.reason && brief.recommendation_id) || detail.coverage?.length ? (
    <details className="pp-explanation">
      <summary>为什么推荐 {brief.name}</summary>
      <Reason person={brief} />
      <Coverage detail={detail} />
    </details>
  ) : null;
}

function TableRows({ table }: { table: CompareTable }) {
  return (
    <tbody>
      {table.rows.map((row) => (
        <tr key={row.text}>
          <th scope="row">
            {row.text}
            <span className="pp-cell-quote">{IMPORTANCE_TEXT[row.importance]}</span>
          </th>
          {row.cells.map((cell, i) => (
            <td key={table.people[i]?.id ?? i}>
              {cell ? (
                <>
                  <span aria-hidden className="pp-level">
                    {LEVEL_MARK[cell.level]}
                  </span>
                  <span className="sr-only">{LEVEL_TEXT[cell.level]}</span>
                  {cell.quote && <span className="pp-cell-quote">「{cell.quote}」</span>}
                </>
              ) : (
                <span className="pp-cell-none">—</span>
              )}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

/** 并排对比：行是这次的判断标准，列是被比较的人；没评过的格子留空 */
export function CompareTableView({
  table,
  actions,
}: {
  table: CompareTable;
  actions: PeopleActions;
}) {
  return (
    <section className="pp" aria-label="并排对比">
      <h2 className="pp-title">{table.focus ? `按「${table.focus}」对比` : "并排对比"}</h2>
      <div className="pp-scroll">
        <table className="pp-table">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">判断标准</span>
              </th>
              {table.people.map((person) => (
                <th key={person.id} scope="col">
                  <button
                    type="button"
                    className="pp-compare-open"
                    aria-label={`查看${person.name}的完整主页`}
                    onClick={() => actions.open(person)}
                  >
                    <Identity name={person.name} profile={person.page} />
                  </button>
                  {person.tagline && <span className="pp-cell-quote">{person.tagline}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <TableRows table={table} />
        </table>
      </div>
    </section>
  );
}
