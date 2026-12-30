import type { EventMember } from "@jiaoji/schema";
import { useState } from "react";
import { useScoring, ScoreRules } from "../manage/scoring";
import type { Contest, Board, Run } from "../activity-types";
import { stamp, type EventClock } from "../manage/clock";
import { useCommand, useRead } from "../manage/commands";
import { ListError, MemberList } from "../manage/members";
import { scoreConfig } from "../modules/contest/state";
import { patchActivity } from "../manage/network";
import { Standings } from "./standings";

type SettingsProps = {
  eventId: string;
  activity: Contest;
  boards: Board[];
  run: Run;
  busy: boolean;
  clock: EventClock;
};

function useContest(props: SettingsProps) {
  const { eventId, activity, run } = props;
  const { config, data } = activity;
  const form = useScoring(config);
  const patch = (change: Record<string, unknown>) =>
    run(() => patchActivity(eventId, activity, change));
  const save = async () => {
    const { tracks, criteria, votes } = form.draft;
    if (!votes.trim()) throw new Error("请填每人可投几票，不开观众投票填 0");
    const next = scoreConfig(config, tracks, criteria, Number(votes));
    await patchActivity(eventId, activity, { config: next });
  };
  const act = useCommand(eventId, activity.id, run);
  const scored = data.results?.some((item) => item.judged_by > 0);
  const locked = scored || !!data.published_at;
  return {
    props,
    config,
    data,
    form,
    patch,
    act,
    scored,
    locked,
    save: async () => {
      if (await run(save)) form.reset();
    },
  };
}

type Settings = ReturnType<typeof useContest>;

export function ContestSettings(props: SettingsProps) {
  const settings = useContest(props);
  const { data, config } = settings;
  return (
    <>
      {!data.published_at && (
        <>
          <BoardPicker settings={settings} />
          <ScoreRules
            form={settings.form}
            save={settings.save}
            busy={props.busy}
            locked={settings.locked}
          />
          <Judges settings={settings} />
          {config.tracks.length > 0 && data.entries.length > 0 && (
            <Assignments settings={settings} />
          )}
        </>
      )}
      <Publication settings={settings} />
    </>
  );
}

function BoardPicker({ settings }: { settings: Settings }) {
  const {
    props: { boards, activity, busy },
    locked,
    patch,
    data,
  } = settings;
  const voted = data.results?.some((result) => result.votes > 0);
  return (
    <label>
      评审对象
      <select
        value={activity.links.entries ?? ""}
        disabled={busy || locked || voted}
        onChange={(e) => void patch({ links: e.target.value ? { entries: e.target.value } : {} })}
      >
        <option value="">选择项目看板</option>
        {boards.map((board) => (
          <option key={board.id} value={board.id}>
            {board.title} · {board.data.entries.length} 件{!board.open && " · 已关闭"}
          </option>
        ))}
      </select>
      {!boards.length && <small>请先添加项目看板。</small>}
    </label>
  );
}

function Judges({ settings }: { settings: Settings }) {
  const [visible, setVisible] = useState(false);
  const {
    config,
    props: { eventId },
  } = settings;
  const { value, error, retry } = useRead<{ items: EventMember[] }>(
    visible ? `/events/${eventId}/members` : null,
    30_000,
  );
  const active = value?.items.filter((member) => member.state === "active") ?? [];
  return (
    <div className="ec-stack">
      <div className="ec-heading">
        <h4>本场评委 · {config.judges.length} 人</h4>
        <button
          type="button"
          aria-expanded={visible}
          className="ev-ghost"
          onClick={() => setVisible(!visible)}
        >
          {visible ? "收起名单" : "选评委"}
        </button>
      </div>
      <small>在这场比赛中逐一指定。成员离场后需要重新指定，评委不能评自己的作品。</small>
      {visible &&
        (error ? (
          <ListError message={error} retry={retry} />
        ) : (
          <MemberList
            people={active}
            loading={!value}
            retry={retry}
            render={(person) => <Judge settings={settings} person={person} />}
          />
        ))}
    </div>
  );
}

function Judge({ settings, person }: { settings: Settings; person: EventMember }) {
  const {
    config,
    patch,
    props: { busy },
  } = settings;
  const id = person.user_id;
  const selected = config.judges.includes(id);
  function toggle() {
    if (selected && !window.confirm(`移除评委“${person.display_name}”？已给出的评分会一并移除。`))
      return;
    const judges = selected
      ? config.judges.filter((existing) => existing !== id)
      : [...config.judges, id];
    void patch({ config: { ...config, judges } });
  }
  return (
    <label className="ec-check">
      <input
        type="checkbox"
        disabled={busy || (!selected && config.judges.length >= 30)}
        checked={selected}
        onChange={toggle}
      />
      {person.display_name}
      {person.role === "organizer"
        ? "（主办方）"
        : person.duties?.includes("judge") && "（活动评委）"}
    </label>
  );
}

function Assignments({ settings }: { settings: Settings }) {
  const {
    data,
    config,
    act,
    props: { busy },
  } = settings;
  return (
    <div className="ec-stack">
      <h4>分配赛道</h4>
      <ul className="act-rows">
        {data.entries.map((entry) => (
          <li key={entry.id}>
            <span>
              {entry.title}
              <small>{entry.by}</small>
            </span>
            <select
              aria-label={entry.title + "的赛道"}
              value={entry.track}
              disabled={busy}
              onChange={(event) =>
                void act("assign", { entry_id: entry.id, track: event.target.value })
              }
            >
              <option value="">未分赛道</option>
              {config.tracks.map((track) => (
                <option key={track}>{track}</option>
              ))}
            </select>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Publication({ settings }: { settings: Settings }) {
  const {
    data,
    act,
    form,
    props: { busy, clock },
  } = settings;
  const published = data.published_at;
  const unscored = data.results?.filter((item) => item.score === null).length ?? 0;
  const missing = unscored ? `还有 ${unscored} 件作品未评分，不计名次。` : "";
  const prompt = published
    ? "撤回公布？本场成员会暂时看不到名次。"
    : missing + "公布后本场可查看名次，打分和投票会停止。确认公布吗？";
  const perform = () => {
    if (window.confirm(prompt)) void act(published ? "unpublish" : "publish", {});
  };
  return (
    <div className="ec-stack">
      <h4>{published ? `已公布 · ${stamp(published, clock.zone)}` : "实时汇总 · 仅管理者可见"}</h4>
      {!data.results?.length ? (
        <p className="act-hint">还没有可评审的项目。</p>
      ) : (
        <Standings data={data} />
      )}
      {!published && missing && <small>{missing}</small>}
      <div className="act-add">
        <button
          type="button"
          className={published ? "ev-ghost" : "ev-primary"}
          onClick={perform}
          disabled={busy || clock.draft || (!published && (!data.entries.length || form.changed))}
        >
          {published ? "撤回公布" : "公布名次"}
        </button>
        {form.changed && <small>请先保存或放弃评分规则的修改。</small>}
      </div>
    </div>
  );
}
