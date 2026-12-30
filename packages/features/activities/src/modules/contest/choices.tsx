import {
  blockDefinition,
  contestScoring,
  contestSource,
  type ActivityView,
  type ContestConfig,
} from "@jiaoji/schema";
import { sourcesFor } from "../../resource-links";
import type { Settings } from "./settings";

type Source = ReturnType<typeof contestSource>;
type Method = ReturnType<typeof contestScoring>;
const sourceNames: Record<Source, string> = {
  entries: "作品",
  teams: "队伍",
  members: "已入场的参加者",
  manual: "我来录入名单",
};
const methodNames: Record<Method, string> = {
  jury: "评委打分",
  audience: "观众投票",
  manual: "我来录比分、得分或名次",
  combined: "评委打分，另列观众票数",
};
const definitions = blockDefinition("contest").settings;
const options = (key: string) => definitions.find((item) => item.key === key)?.choices ?? [];

export function sourceChange(config: ContestConfig, items: ActivityView[], source: Source) {
  const candidates = source === "entries" || source === "teams" ? sourcesFor(items, source) : [];
  const links = candidates.length === 1 ? { [source]: candidates[0]!.id } : {};
  const next = { ...config, source };
  delete next.entrants;
  return { config: next, links };
}

export function methodChange(config: ContestConfig, scoring: Method) {
  const votes = scoring === "audience" ? Math.max(1, config.audience_votes) : config.audience_votes;
  const judges = scoring === "jury" || scoring === "combined" ? config.judges : [];
  return { ...config, scoring, audience_votes: votes, judges };
}

function ProviderPicker({ settings, source }: { settings: Settings; source: "teams" | "entries" }) {
  const {
    props: { items, activity },
    patch,
    fixed,
  } = settings;
  const candidates = sourcesFor(items, source);
  const label = source === "entries" ? "作品来源" : "队伍来源";
  function connect(id: string) {
    void patch({ links: id ? { [source]: id } : {} });
  }
  return (
    <label>
      {label}
      <select
        disabled={fixed}
        value={activity.links[source] ?? ""}
        onChange={(event) => connect(event.target.value)}
      >
        <option value="">请选择{label}</option>
        {candidates.map((item, index) => (
          <option value={item.id} key={item.id}>
            {item.title}
            {candidates.length > 1 && " " + (index + 1)}
            {!item.open && " · 已关闭"}
          </option>
        ))}
      </select>
      {!candidates.length && (
        <small>请先添加{source === "teams" ? "组队板块" : "作品板块"}，或改为自己录入名单。</small>
      )}
    </label>
  );
}

function SourcePicker({ settings }: { settings: Settings }) {
  const {
    config,
    props: { items },
    patch,
    fixed,
  } = settings;
  const source = contestSource(config);
  function select(next: Source) {
    if (config.entrants?.length && !window.confirm("更换来源会移除已录入的名单。确认更换吗？"))
      return;
    void patch(sourceChange(config, items, next));
  }
  return (
    <>
      <label>
        参赛的是
        <select
          value={source}
          disabled={fixed}
          onChange={(event) => select(event.target.value as Source)}
        >
          {options("source").map((value) => (
            <option key={value} value={value}>
              {sourceNames[value as Source]}
            </option>
          ))}
        </select>
      </label>
      {(source === "entries" || source === "teams") && (
        <ProviderPicker settings={settings} source={source} />
      )}
      {source === "members" && (
        <small>
          名单随入场情况更新。若只有主办方能查看名单，其他人也无法查看参赛者、投票或打分。
        </small>
      )}
    </>
  );
}

export function Choices({ settings }: { settings: Settings }) {
  const { config, patch, fixed } = settings;
  function select(method: Method) {
    const next = methodChange(config, method);
    if (
      config.judges.length &&
      !next.judges.length &&
      !window.confirm("更换计分方式会移除这场比赛的评委。确认更换吗？")
    )
      return;
    void patch({ config: next });
  }
  return (
    <div className="ec-stack">
      <div className="act-form">
        <SourcePicker settings={settings} />
        <label>
          怎么算成绩
          <select
            value={contestScoring(config)}
            disabled={fixed}
            onChange={(event) => select(event.target.value as Method)}
          >
            {options("scoring").map((value) => (
              <option key={value} value={value}>
                {methodNames[value as Method]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {settings.started && <small>已有成绩或投票，不能更换参赛来源或计分方式。</small>}
    </div>
  );
}
