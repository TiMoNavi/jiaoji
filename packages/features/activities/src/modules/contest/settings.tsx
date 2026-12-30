import { contestSource, contestScoring, type EventMember } from "@jiaoji/schema";
import { useState } from "react";
import type { Contest } from "../../activity-types";
import type { SettingsPage } from "../../module-pages";
import { useMemberRevision } from "../../manage/live";
import { useCommand, useRead } from "../../manage/commands";
import { patchActivity } from "../../manage/network";
import { ListError, MemberList } from "../../manage/members";
import { stamp } from "../../manage/clock";
import { ScoreRules, useScoring } from "./scoring";
import { scoreConfig, sourceReady, usesJury } from "./state";
import { Choices } from "./choices";
import { Roster, useRoster } from "./roster";
import { RecordResult, useRecord } from "./record";
import { Standings } from "./standings";

type SettingsProps = SettingsPage<Contest>;
function useContest(props: SettingsProps) {
  const { eventId, activity, run, busy, items } = props;
  const { config, data } = activity;
  const form = useScoring(config);
  const roster = useRoster(activity);
  const record = useRecord(data);
  const patch = (change: Record<string, unknown>) =>
    run(() => patchActivity(eventId, activity, change));
  const act = useCommand(eventId, activity.id, run);
  const locked = Boolean(data.published_at || data.results?.some((row) => row.judged_by));
  const started = Boolean(locked || data.manual?.length || data.results?.some((row) => row.votes));
  const dirty = form.changed || roster.changed || record.changed;
  const ready = sourceReady(activity, items, props.clock.now);
  const save = async () => {
    const { tracks, criteria, votes } = form.draft;
    if (!votes.trim()) throw new Error("请填写每人可投几票");
    const next = scoreConfig(config, tracks, criteria, Number(votes));
    await patchActivity(eventId, activity, { config: next });
  };
  return {
    props,
    config,
    data,
    form,
    roster,
    record,
    patch,
    act,
    locked,
    started,
    dirty,
    ready,
    fixed: started || dirty || busy,
    save: async () => {
      if (await run(save)) form.reset();
    },
  };
}
export type Settings = ReturnType<typeof useContest>;

// 相同窗口可能收到别处公布、切换来源或撤下参赛项的更新。失去编辑入口后仍能主动放弃旧草稿。
function PendingChanges({ settings }: { settings: Settings }) {
  const { record, roster, config, data, form, dirty } = settings;
  const lostRoster = roster.changed && contestSource(config) !== "manual";
  const lostRecord =
    record.changed && (contestScoring(config) !== "manual" || !data.entries.length);
  if (!dirty || (!data.published_at && !lostRecord && !lostRoster)) return null;
  function reset() {
    if (lostRecord || data.published_at) record.reset();
    if (lostRoster || data.published_at) roster.reset();
    if (data.published_at) form.reset();
  }
  return (
    <div role="alert" className="act-add">
      <span>比赛已更新，部分修改不能继续提交。请核对最新名单和成绩。</span>
      <button type="button" className="ev-ghost" onClick={reset}>
        放弃失效的修改
      </button>
    </div>
  );
}

export function ContestSettings(props: SettingsProps) {
  const settings = useContest(props);
  const { config, data, form, locked, save, record, roster } = settings;
  return (
    <>
      <PendingChanges settings={settings} />
      {!data.published_at && (
        <>
          <Choices settings={settings} />
          {contestSource(config) === "manual" && <Roster settings={settings} />}
          <ScoreRules
            config={config}
            form={form}
            locked={locked}
            save={save}
            busy={props.busy || record.changed || roster.changed}
          />
          {usesJury(config) && <Judges settings={settings} />}
          {config.tracks.length > 0 && data.entries.length > 0 && (
            <Assignments settings={settings} />
          )}
          {contestScoring(config) === "manual" && data.entries.length > 0 && (
            <RecordResult settings={settings} />
          )}
          {props.clock.ended && <small>{afterEnd(config)}</small>}
        </>
      )}
      <Publication settings={settings} />
    </>
  );
}

function afterEnd(config: Contest["config"]) {
  if (usesJury(config)) return "活动已结束，评委仍可在比赛截止前打分。";
  if (contestScoring(config) === "manual") return "活动已结束，主办方仍可在比赛截止前录入成绩。";
  return "活动已结束，观众投票已停止。";
}

function useJudgeCandidates(eventId: string, visible: boolean) {
  const revision = useMemberRevision();
  return useRead<{ items: EventMember[] }>(
    visible ? `/events/${eventId}/members` : null,
    undefined,
    revision,
  );
}

function Judges({ settings }: { settings: Settings }) {
  const [visible, setVisible] = useState(false);
  const { config } = settings;
  const { value, error, retry } = useJudgeCandidates(settings.props.eventId, visible);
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
      <small>
        在这场比赛中逐一指定。成员离场后需要重新指定，评委不能给自己参与的队伍、作品或本人打分。
      </small>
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
        disabled={busy || settings.dirty || (!selected && config.judges.length >= 30)}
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
        {data.entries.map((entry, index) => (
          <li key={entry.id}>
            <span>
              {index + 1} · {entry.title}
              <small>{entry.by}</small>
            </span>
            <select
              aria-label={index + 1 + " · " + entry.title + "的赛道"}
              value={entry.track}
              disabled={busy || settings.dirty}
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

function missingMarks(settings: Settings) {
  const { data, config } = settings;
  if (usesJury(config)) {
    const missing = data.results?.filter((row) => row.score === null).length ?? 0;
    return missing ? "还有 " + missing + " 项未评分，不计名次。" : "";
  }
  if (contestScoring(config) !== "manual") return "";
  const missing = data.entries.length - (data.manual?.length ?? 0);
  return missing ? "还有 " + missing + " 项未录入成绩。" : "";
}

function Publication({ settings }: { settings: Settings }) {
  const { data, config, act, dirty } = settings;
  const { busy, clock } = settings.props;
  const published = data.published_at;
  const missing = missingMarks(settings);
  const noScores = contestScoring(config) === "manual" && !data.manual?.length;
  const disabled =
    busy || clock.draft || (!published && (!data.entries.length || noScores || dirty));
  const prompt = published
    ? "撤回公布？本场成员会暂时看不到名次。"
    : missing + "公布后成绩锁定，打分和投票会停止。确认公布吗？";
  const perform = () => {
    if (window.confirm(prompt)) void act(published ? "unpublish" : "publish", {});
  };
  return (
    <div className="ec-stack">
      <h4>{published ? "已公布 · " + stamp(published, clock.zone) : "实时汇总 · 仅管理者可见"}</h4>
      {!data.results?.length ? (
        <p className="act-hint">还没有参赛项。</p>
      ) : (
        <Standings data={data} config={config} />
      )}
      {!published && missing && <small>{missing}</small>}
      <div className="act-add">
        <button
          type="button"
          className={published ? "ev-ghost" : "ev-primary"}
          onClick={perform}
          disabled={disabled}
        >
          {published ? "撤回公布" : "公布名次"}
        </button>
        {!published && dirty && <small>请先保存或放弃未完成的修改。</small>}
      </div>
    </div>
  );
}
