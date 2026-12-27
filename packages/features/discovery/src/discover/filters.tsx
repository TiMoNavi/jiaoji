import { ArrowDownUp, ChevronDown, RefreshCw } from "lucide-react";
import { directions } from "./choices";
import { activeNeeds } from "./needs";
import { labels, type Kind } from "./route";
import type { Navigation } from "./entry";
import type { Ready } from "./load";
import { enabled } from "./activities";

type Props = Navigation & { page: Ready };
function Options({ page, select }: Props) {
  const { route, team, needs } = page;
  const options = team
    ? [
        { value: "", label: "全部招募缺口" },
        ...team.gaps.map((label, index) => ({ value: String(index), label })),
      ]
    : directions(activeNeeds(needs?.items ?? []));
  const selected = team ? (route.gap ?? "") : (route.direction ?? "");
  function change(value: string) {
    if (team) select({ ...route, gap: value === "" ? undefined : Number(value) });
    else select({ ...route, direction: value || undefined, kind: value ? "person" : undefined });
  }
  return (
    <label className="jd-direction">
      <ArrowDownUp size={16} aria-hidden />
      <span>{team ? "招募缺口" : "换个方向"}</span>
      <select
        aria-label={team ? "选择队伍缺口" : "选择推荐方向"}
        value={selected}
        onChange={(e) => change(e.target.value)}
      >
        {options.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
      <ChevronDown size={16} aria-hidden />
    </label>
  );
}

export function choices(page: Ready) {
  return (Object.keys(labels) as Kind[]).filter((kind) => kind === "person" || enabled(page, kind));
}

export function currentKind(page: Ready) {
  const kind = page.route.kind;
  return kind && choices(page).includes(kind) ? kind : undefined;
}
function Categories({ page, select }: Props) {
  const available = choices(page);
  if (available.length === 1) return null;
  const selected = currentKind(page);
  return (
    <div className="jd-tabs" role="group" aria-label="按内容筛选">
      <button aria-pressed={!selected} onClick={() => select({ ...page.route, kind: undefined })}>
        全部
      </button>
      {available.map((kind) => (
        <button
          key={kind}
          aria-pressed={selected === kind}
          onClick={() => select({ ...page.route, kind })}
        >
          {labels[kind]}
        </button>
      ))}
    </div>
  );
}

export function Filters(props: Props) {
  const { page, refresh } = props;
  return (
    <div className="jd-filter">
      <div className="jd-actions">
        {!page.feed.ended ? <Options {...props} /> : <b>看过的推荐</b>}
        <button className="jd-primary" onClick={refresh}>
          <RefreshCw size={16} />
          {page.feed.ended ? "刷新" : "换一批"}
        </button>
      </div>
      {!page.team && <Categories {...props} />}
    </div>
  );
}
