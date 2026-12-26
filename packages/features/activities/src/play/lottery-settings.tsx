import { useEffect, useState } from "react";
import { activityAction, newId } from "../activity-api";
import { Winners } from "./display";
import type { Lottery, Run } from "../activity-types";

type Source = { id: string; title: string };
type SettingsProps = {
  eventId: string;
  activity: Lottery;
  checkins: Source[];
  taskLists: Source[];
  run: Run;
  busy: boolean;
  onSave: (change: { config?: Lottery["config"]; links?: Record<string, string> }) => void;
};

function useDrawing(props: SettingsProps) {
  const { activity, run, eventId, onSave, checkins, taskLists } = props;
  const { config, data, links } = activity;
  const [prizes, setPrizes] = useState(config.prizes);

  useEffect(() => setPrizes(config.prizes), [JSON.stringify(config.prizes)]);

  const act = (action: string, input: unknown) =>
    run(() => activityAction(eventId, activity.id, action, input));

  function link(slot: string, id: string) {
    const { [slot]: _old, ...rest } = links;
    onSave({ links: id ? { ...rest, [slot]: id } : rest });
  }

  const sources = [
    { slot: "attendees", label: "只抽签到过的人", list: checkins },
    { slot: "completions", label: "只抽完成打卡的人", list: taskLists },
  ];
  return { props, config, data, links, prizes, setPrizes, act, link, sources };
}
type Drawing = ReturnType<typeof useDrawing>;

export function LotterySettings(props: SettingsProps) {
  const drawing = useDrawing(props);
  const { data, prizes, act } = drawing;
  const { activity } = props;
  return (
    <>
      {renderParticipationRules(drawing)}
      {prizes.map((prize, index) => renderPrize(prize, index, drawing))}
      {renderPrizeActions(drawing)}
      <b>中奖名单（还能抽 {data.remaining ?? 0} 人）</b>
      <Winners
        activity={activity}
        onVoid={(winner) => {
          if (window.confirm(`作废 ${winner.name} 的中奖？作废后这个人不会再被抽中。`)) {
            void act("void", { user_id: winner.user_id });
          }
        }}
      />
    </>
  );
}

function renderParticipationRules(drawing: Drawing) {
  const {
    links,
    props: { busy },
    sources,
    link,
  } = drawing;
  return (
    <div className="act-form">
      {sources.map(({ slot, label, list }) => (
        <label key={slot} className="act-link">
          <span>{label}</span>
          <select
            value={links[slot] ?? ""}
            disabled={busy}
            onChange={(event) => link(slot, event.target.value)}
          >
            <option value="">不限</option>
            {list.map((source) => (
              <option key={source.id} value={source.id}>
                {source.title}
              </option>
            ))}
          </select>
        </label>
      ))}
      {links.completions && renderMinimumTasks(drawing)}
    </div>
  );
}

function renderMinimumTasks({ config, props: { busy, onSave } }: Drawing) {
  return (
    <label className="act-link">
      <span>至少完成几项</span>
      <input
        key={config.min_tasks}
        type="number"
        min={1}
        max={30}
        disabled={busy}
        defaultValue={config.min_tasks}
        onBlur={(event) => {
          const min_tasks = Number(event.target.value);
          if (min_tasks !== config.min_tasks) onSave({ config: { ...config, min_tasks } });
        }}
      />
    </label>
  );
}

type Prize = Lottery["config"]["prizes"][number];

function renderPrize(prize: Prize, index: number, drawing: Drawing) {
  const { prizes, setPrizes, config } = drawing;
  function update(change: Partial<Prize>) {
    setPrizes(prizes.map((item) => (item.id === prize.id ? { ...item, ...change } : item)));
  }
  return (
    <div key={prize.id} className="act-add">
      <input
        aria-label={`奖项 ${index + 1} 名称`}
        placeholder="奖项名称"
        maxLength={40}
        value={prize.name}
        onChange={(event) => update({ name: event.target.value })}
      />
      <input
        aria-label={`奖项 ${index + 1} 名额`}
        type="number"
        min={1}
        max={100}
        value={prize.count}
        onChange={(event) => update({ count: Number(event.target.value) })}
      />
      <button
        type="button"
        className="ap-link"
        onClick={() => setPrizes(prizes.filter((p) => p.id !== prize.id))}
      >
        删
      </button>
      {config.prizes.some((p) => p.id === prize.id) && renderDrawButton(prize, drawing)}
    </div>
  );
}

function renderDrawButton(prize: Prize, { props: { busy }, data, act }: Drawing) {
  return (
    <button
      type="button"
      className="ev-primary"
      disabled={busy || data.winners.filter((w) => w.prize_id === prize.id).length >= prize.count}
      onClick={() => {
        if (window.confirm(`现在开“${prize.name}”？中奖名单本场所有人可见。`)) {
          void act("draw", { prize_id: prize.id });
        }
      }}
    >
      开奖
    </button>
  );
}

function renderPrizeActions({ prizes, setPrizes, config, props: { busy, onSave } }: Drawing) {
  return (
    <div className="act-add">
      <button
        type="button"
        className="ap-link"
        disabled={prizes.length >= 10}
        onClick={() => setPrizes([...prizes, { id: newId(), name: "", count: 1 }])}
      >
        ＋ 奖项
      </button>
      {JSON.stringify(prizes) !== JSON.stringify(config.prizes) && (
        <button
          type="button"
          className="ev-primary"
          disabled={busy || prizes.some((prize) => !prize.name.trim())}
          onClick={() => onSave({ config: { ...config, prizes } })}
        >
          保存奖项
        </button>
      )}
    </div>
  );
}
