import { useState } from "react";
import { ExpiredPoster, usePosterObject } from "../../poster/target";
import { PosterTools } from "../../poster/tools";
import { projectPoster } from "./poster";
import { Contributions } from "./contributions";
import { linkedTeams } from "./state";
import { ProjectDetails } from "../../teams/project-details";
import { nextLinks } from "../../resource-links";
import type { EntryView } from "@jiaoji/schema";
import { ReportContent } from "@jiaoji/web-kit/event/report-content";
import { EntryFiles, FilesNotice, useEntryFiles } from "../../activity-files";
import { Confirm, Heading } from "../../activity-controls";
import { stageOf, displayTime, activityHref } from "../../activity-state";
import type { BlockProps, Board } from "../../activity-types";
import { EntryForm } from "../../teams/forms";
import { useAct } from "../../teams/actions";

function useBoard(props: BlockProps<Board>) {
  const { activity, eventId, items, ended, onChange } = props;
  const { entries, by_team } = activity.data;
  const mine = entries.find((entry) => entry.mine);
  const teams = linkedTeams(activity, items);
  const team = teams?.data.teams.find((item) => item.id === teams.data.my_team_id);
  const missing = by_team && (!team || team.hidden);
  const phase = stageOf(activity, ended);
  const canSubmit = phase === "active" && !missing;
  const changes = useAct(eventId, activity.id, onChange);
  const list = useEntryFiles(eventId, activity.id, entries);
  const [opened, show] = useState<{ version?: string; team?: string } | null>(null);
  const edit = () => show({ version: mine?.updated_at, team: team?.id });
  const close = () => show(null);
  const outdated = opened && (opened.version !== mine?.updated_at || opened.team !== team?.id);
  const sorted = entries.toSorted((a, b) => Number(b.mine) - Number(a.mine));
  const contests = nextLinks(items, activity.id);
  return {
    props,
    mine,
    sorted,
    teams,
    team,
    missing,
    phase,
    canSubmit,
    ...changes,
    list,
    opened,
    edit,
    close,
    outdated,
    contests,
  };
}
type State = ReturnType<typeof useBoard>;
function boardHint(state: State) {
  if (state.phase === "upcoming") return "还没到提交时间，请在开放后回来。";
  if (state.phase !== "active") return "提交已截止，可以继续查看作品和附件。";
  if (!state.props.activity.data.by_team) return "每人一份作品。提交后可继续修改并添加附件。";
  if (state.missing) return "按队伍交件，请先建队或加入一支队伍。";
  return `${state.team?.name} · 全队共用一份作品，任一队员可修改。`;
}
export function BoardBlock(props: BlockProps<Board>) {
  const focus = usePosterObject(props.activity.data.entries);
  if (focus === null) return <ExpiredPoster />;
  if (focus) return <FeaturedProject props={props} entry={focus} />;
  return <ProjectList {...props} />;
}

function FeaturedProject({ props, entry }: { props: BlockProps<Board>; entry: EntryView }) {
  const state = useBoard(props);
  return (
    <>
      {state.alert}
      <FilesNotice list={state.list} />
      <Project key={entry.id} state={state} entry={entry} />
    </>
  );
}

function ProjectList(props: BlockProps<Board>) {
  const state = useBoard(props);
  const { sorted, mine, list, alert, contests } = state;
  return (
    <>
      <Heading {...props} summary={boardHint(state)} />
      <Compose state={state} />
      {alert}
      <FilesNotice list={list} />
      {sorted.length > 0 && (
        <div className="ac-title">
          <h3>全部作品 · {sorted.length}</h3>
          {contests.map(({ item, label }) => (
            <a key={item.id} className="ac-link" href={activityHref(props.code, item)}>
              {label}
            </a>
          ))}
        </div>
      )}
      {!sorted.length && <p className="ac-empty">还没有人提交作品。</p>}
      <div className="ac-cards">
        {sorted.map((entry) => (
          <Project key={entry.id} entry={entry} state={state} />
        ))}
      </div>
      {!mine && state.phase === "active" && state.missing && !state.teams?.open && (
        <p className="ac-muted">组队板块已关闭。如需入队，请联系主办方。</p>
      )}
    </>
  );
}
function Compose({ state }: { state: State }) {
  const { canSubmit, phase, teams, props, mine, opened, edit, close, outdated } = state;
  if (!canSubmit) {
    if (phase !== "active" || !teams?.open) return null;
    return (
      <a className="ac-primary" href={activityHref(props.code, teams)}>
        去组队
      </a>
    );
  }
  if (!opened)
    return (
      <div className="ac-actions">
        <button className="ac-primary" type="button" onClick={edit}>
          {mine ? "修改作品" : "提交作品"}
        </button>
        {mine && <span className="ac-muted">已交件 · 在下方管理附件</span>}
      </div>
    );
  if (outdated)
    return (
      <div className="ac-warning" role="alert">
        <p>队伍或作品已更新。请重新查看最新版本后再修改。</p>
        <button type="button" className="ac-link" onClick={close}>
          查看最新作品
        </button>
      </div>
    );
  return (
    <EntryForm
      teamId={state.team?.id ?? null}
      eventId={props.eventId}
      activityId={props.activity.id}
      initial={mine}
      act={state.act}
      busy={state.busy}
      close={close}
    />
  );
}
function Project({ entry, state }: { entry: EntryView; state: State }) {
  const {
    list,
    canSubmit,
    props: { eventId, activity, timeZone },
    busy,
    act,
  } = state;
  const write = entry.mine && canSubmit;
  return (
    <article className="ac-card" data-mine={entry.mine} data-ac-target={entry.id} tabIndex={-1}>
      <ProjectHeader entry={entry} timeZone={timeZone} />
      <ProjectDetails entry={entry} />
      <Contributions
        entry={entry}
        canChange={write}
        eventId={eventId}
        activityId={activity.id}
        busy={busy}
        act={act}
      />
      <EntryFiles
        key={String(write)}
        list={list}
        entryId={entry.id}
        canUpload={write}
        timeZone={timeZone}
      />
      <ProjectActions entry={entry} state={state} />
      {entry.mine && (
        <PosterTools state={state} adapter={projectPoster} subject={entry} title={entry.title} />
      )}
    </article>
  );
}

function ProjectActions({ entry, state }: { entry: EntryView; state: State }) {
  const {
    busy,
    act,
    props: { eventId, activity },
  } = state;
  const write = entry.mine && state.canSubmit;
  return (
    <>
      {" "}
      {write && (
        <Confirm
          label="撤回作品"
          disabled={busy}
          question={`撤回后本场成员将看不到“${entry.title}”和相关附件，确定撤回？`}
          onConfirm={() => void act("remove", { entry_id: entry.id }, "作品已撤回")}
        />
      )}
      {!entry.mine && (
        <ReportContent
          eventId={eventId}
          kind="project"
          activityId={activity.id}
          targetId={entry.id}
        />
      )}
    </>
  );
}
function ProjectHeader({ entry, timeZone }: { entry: EntryView; timeZone: string }) {
  return (
    <>
      <div className="ac-title">
        <h3>{entry.title}</h3>
        {entry.mine && (
          <span className="ac-badge" data-active="true">
            {entry.team_id ? "本队作品" : "我的作品"}
          </span>
        )}
      </div>
      <p className="ac-meta">
        {entry.by} · {displayTime(entry.updated_at, timeZone)} 更新
      </p>
      {entry.team_id && (
        <p className="ac-muted">{entry.members.map((person) => person.display_name).join("、")}</p>
      )}
    </>
  );
}
