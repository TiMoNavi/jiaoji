import type { ActivityView } from "@jiaoji/schema";
import { newId } from "../../activity-api";
import type { Lottery, Run } from "../../activity-types";
import { type EventClock } from "../../manage/clock";
import { Discard, useCommand, useDraft } from "../../manage/commands";
import { drawReason, prizeSlots } from "./draw";
import { statusOf } from "../../manage/model";
import { Winners } from "./display";

type SettingsProps = {
  eventId: string;
  activity: Lottery;
  checkins: ActivityView[];
  taskLists: ActivityView[];
  run: Run;
  busy: boolean;
  clock: EventClock;
  onSave: (change: {
    config: Lottery["config"];
    links: Record<string, string>;
  }) => Promise<boolean>;
};

type Prize = Lottery["config"]["prizes"][number];

function useDrawing(props: SettingsProps) {
  const { eventId, activity, run, onSave } = props;
  const act = useCommand(eventId, activity.id, run);
  const { config, data, links } = activity;
  const form = useDraft({ links, prizes: config.prizes, minimum: String(config.min_tasks) });
  const { draft, change } = form;
  function link(slot: string, id: string) {
    const { [slot]: _previous, ...rest } = draft.links;
    change({ ...draft, links: id ? { ...rest, [slot]: id } : rest });
  }
  function update(id: string, patch?: Partial<Prize>) {
    const prizes = draft.prizes.flatMap((p) =>
      p.id !== id ? [p] : patch ? [{ ...p, ...patch }] : [],
    );
    change({ ...draft, prizes });
  }
  function add() {
    const prize = { id: newId(), name: "", count: 1 };
    change({ ...draft, prizes: [...draft.prizes, prize] });
  }
  async function save() {
    const prizes = draft.prizes.map((p) => ({ ...p, name: p.name.trim() }));
    const min_tasks = draft.links.completions ? Number(draft.minimum) : config.min_tasks;
    const next = { ...config, prizes, min_tasks };
    if (await onSave({ config: next, links: draft.links })) form.reset();
  }
  return { props, form, act, config, data, link, update, add, save };
}

type Drawing = ReturnType<typeof useDrawing>;

export function LotterySettings(props: SettingsProps) {
  const drawing = useDrawing(props);
  const { form, act, data } = drawing;
  const { activity, busy } = props;
  return (
    <>
      <PrizeSettings drawing={drawing} />
      <Draws drawing={drawing} />
      {data.winners.length > 0 && (
        <Winners
          activity={activity}
          disabled={busy || form.changed}
          onVoid={(winner) => {
            if (
              window.confirm(
                `作废“${winner.name}”的中奖记录？该成员不再参加，空出的名额可手动补抽。`,
              )
            ) {
              void act("void", { user_id: winner.user_id });
            }
          }}
        />
      )}
    </>
  );
}

function Participation({ drawing }: { drawing: Drawing }) {
  const {
    form: { draft, change },
    data,
    props: { taskLists },
  } = drawing;
  const list = taskLists.find((item) => item.id === draft.links.completions);
  const total = list && "tasks" in list.config ? list.config.tasks.length : 0;
  return (
    <>
      <h4>谁能参加</h4>
      <small>同时设置签到和打卡时，需要两项都满足。每人只能中奖一次。</small>
      <div className="act-form">
        <Sources drawing={drawing} />
        {draft.links.completions && (
          <label>
            至少完成几项（共 {total} 项）
            <input
              type="number"
              required
              min={1}
              max={total || 30}
              value={draft.minimum}
              onChange={(event) => change({ ...draft, minimum: event.target.value })}
            />
          </label>
        )}
      </div>
      {data.winners.length > 0 && <small>已有中奖记录，不能更换关联板块。</small>}
    </>
  );
}

function PrizeEditor({ prize, index, drawing }: { prize: Prize; index: number; drawing: Drawing }) {
  const { update, data } = drawing;
  const drawn = data.winners.filter((row) => row.prize_id === prize.id).length;
  return (
    <div className="ec-number-row">
      <label>
        奖项 {index + 1} 名称
        <input
          required
          value={prize.name}
          maxLength={40}
          onChange={(e) => update(prize.id, { name: e.target.value })}
        />
      </label>
      <label>
        名额
        <input
          required
          type="number"
          min={Math.max(1, drawn)}
          max={100}
          value={prize.count || ""}
          onChange={(e) => update(prize.id, { count: Number(e.target.value) })}
        />
      </label>
      <button
        type="button"
        className="ap-link ec-danger"
        disabled={drawn > 0}
        aria-label={`移除奖项 ${index + 1}`}
        onClick={() => update(prize.id)}
      >
        移除
      </button>
    </div>
  );
}

function Draws({ drawing }: { drawing: Drawing }) {
  const {
    props: { activity, clock },
    data,
    config,
  } = drawing;
  if (!config.prizes.length) return null;
  const status = statusOf(activity, clock);
  const remaining = data.remaining ?? 0;
  return (
    <div className="ec-stack">
      <div className="ec-stat">
        <span>已中奖 {data.winners.length} 人</span>
        <strong>{status === "已开放" ? `还能抽 ${remaining} 人` : status}</strong>
      </div>
      {data.empty_reason && <p className="ec-note">{data.empty_reason}</p>}
      <ul className="act-rows">
        {config.prizes.map((prize) => (
          <DrawAction key={prize.id} prize={prize} drawing={drawing} />
        ))}
      </ul>
      {data.winners.length > 0 && <h4>中奖名单</h4>}
    </div>
  );
}

function DrawAction({ prize, drawing }: { prize: Prize; drawing: Drawing }) {
  const {
    props: { activity, clock, busy },
    form,
    act,
    data,
  } = drawing;
  const reason = drawReason(activity, prize, clock, form.changed);
  const available = prizeSlots(activity, prize);
  const draw = () => {
    const count = Math.min(data.remaining ?? 0, available);
    if (window.confirm(`现在抽取“${prize.name}”？预计抽出 ${count} 人，中奖名单会在本场展示。`)) {
      void act("draw", { prize_id: prize.id });
    }
  };
  return (
    <li>
      <span>
        {prize.name}
        <small>
          剩余 {available} / {prize.count} 份
        </small>
      </span>
      {reason ? (
        <small>{reason === data.empty_reason ? "等待成员达标" : reason}</small>
      ) : (
        <button type="button" className="ev-primary" disabled={busy} onClick={draw}>
          {available < prize.count ? "补抽" : "开奖"}
        </button>
      )}
    </li>
  );
}

function PrizeSettings({ drawing }: { drawing: Drawing }) {
  const { form, save } = drawing;
  return (
    <form
      className="ec-stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (!form.stale && form.changed) void save();
      }}
    >
      <Participation drawing={drawing} />
      <h4>奖项和名额</h4>
      {!form.draft.prizes.length && (
        <p className="act-hint">添加并保存奖项后，由主办方手动开奖。</p>
      )}
      {form.draft.prizes.map((prize, index) => (
        <PrizeEditor key={prize.id} drawing={drawing} index={index} prize={prize} />
      ))}
      <PrizeCommands drawing={drawing} />
    </form>
  );
}

function PrizeCommands({ drawing }: { drawing: Drawing }) {
  const {
    form,
    add,
    props: { busy },
  } = drawing;
  return (
    <div className="act-add">
      <button
        type="button"
        className="ap-link"
        onClick={add}
        disabled={busy || form.draft.prizes.length >= 10}
      >
        添加奖项
      </button>
      {form.changed && (
        <>
          <button
            type="submit"
            className="ev-primary"
            disabled={busy || form.stale || form.draft.prizes.some((p) => !p.name.trim())}
          >
            保存抽奖设置
          </button>
          <Discard stale={form.stale} reset={form.reset} />
        </>
      )}
    </div>
  );
}

function Sources({ drawing }: { drawing: Drawing }) {
  const {
    props: { checkins, taskLists, busy },
    form: { draft },
    link,
    data,
  } = drawing;
  const sources = [
    { slot: "attendees", label: "签到要求", list: checkins },
    { slot: "completions", label: "打卡要求", list: taskLists },
  ];
  return (
    <>
      {sources.map(({ slot, list, label }) => (
        <label key={slot}>
          {label}
          <select
            value={draft.links[slot] ?? ""}
            disabled={busy || data.winners.length > 0}
            onChange={(event) => link(slot, event.target.value)}
          >
            <option value="">不限</option>
            {list.map((source) => (
              <option key={source.id} value={source.id}>
                {source.title}
                {!source.open && " · 已关闭"}
              </option>
            ))}
          </select>
        </label>
      ))}
    </>
  );
}
