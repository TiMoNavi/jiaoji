import { CloudState } from "@jiaoji/web-kit/sky";
import { useState } from "react";
import { ExpiredPoster, usePosterObject } from "../../poster/target";
import { PosterTools } from "../../poster/tools";
import { projectPoster } from "./poster";
import { Contributions } from "./contributions";
import {
  submissionTargets,
  entrySelection,
  selectionChanged,
  withdrawal,
  type Selection,
} from "./state";
import { useRead } from "../../manage/commands";
import { matchesPageAccount } from "@jiaoji/web-kit/lib/session";
import { ProjectDetails } from "../../teams/project-details";
import { nextLinks } from "../../resource-links";
import { Uuid, type EntryView } from "@jiaoji/schema";
import { ReportContent } from "@jiaoji/web-kit/event/report-content";
import { EntryFiles, FilesNotice, useEntryFiles } from "../../activity-files";
import { Confirm, Heading } from "../../activity-controls";
import { stageOf, displayTime, activityHref } from "../../activity-state";
import type { BlockProps, Board } from "../../activity-types";
import { EntryForm } from "../../teams/forms";
import { useAct } from "../../teams/actions";

function useBoard(props: BlockProps<Board>) {
  const { activity, eventId, items, ended, onChange } = props;
  const { entries } = activity.data;
  const targets = submissionTargets(activity, items);
  const { team, mine, personal } = targets;
  const phase = stageOf(activity, ended);
  const canSubmit = phase === "active" && !targets.missing;
  const account = useRead<{ id: string }>(canSubmit ? "/account/me" : null);
  const id = Uuid.safeParse(account.value?.id).data?.toLowerCase();
  const userId = id && matchesPageAccount(id) ? id : undefined;
  const changes = useAct(eventId, activity.id, onChange);
  const list = useEntryFiles(eventId, activity.id, entries);
  const [opened, show] = useState<Selection | null>(null);
  const edit = (entry?: EntryView) => show(entrySelection(activity, team?.id, entry));
  const selected = opened?.id && opened.id === personal?.id ? personal : mine;
  const outdated = opened && selectionChanged(opened, entrySelection(activity, team?.id, selected));
  return {
    ...targets,
    ...changes,
    props,
    phase,
    canSubmit,
    account,
    userId,
    list,
    opened,
    selected,
    edit,
    close: () => show(null),
    outdated,
    sorted: entries.toSorted((a, b) => Number(b.mine) - Number(a.mine)),
    contests: nextLinks(items, activity.id),
  };
}
type State = ReturnType<typeof useBoard>;
function boardHint(state: State) {
  if (state.phase === "upcoming") return "还没到提交时间，请在开放后回来。";
  if (state.phase !== "active") return "提交已截止，可以继续查看作品和附件。";
  if (!state.props.activity.data.by_team) return "每人一份作品。提交后可继续修改并添加附件。";
  if (state.mixed && !state.team) return "可先交个人作品，组队后还能另交一份团队作品。";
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
      {!sorted.length && <CloudState className="ac-empty">还没有人提交作品。</CloudState>}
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
function StartSubmission({ state }: { state: State }) {
  const { mine, team, mixed, personal, edit, teams, props } = state;
  const label = mixed ? (team ? "团队作品" : "个人作品") : "作品";
  return (
    <div className="ac-actions">
      <button className="ac-primary" type="button" onClick={() => edit(mine)}>
        {mine ? "修改" : "提交"}
        {label}
      </button>
      {personal && (
        <button className="ac-link" type="button" onClick={() => edit(personal)}>
          修改个人作品
        </button>
      )}
      {mixed && !team && teams?.open && (
        <a className="ac-link" href={activityHref(props.code, teams)}>
          去组队
        </a>
      )}
      {mine && <span className="ac-muted">已交件 · 在下方管理附件</span>}
    </div>
  );
}

function Compose({ state }: { state: State }) {
  const { canSubmit, phase, teams, props, userId, account, opened, close, outdated } = state;
  if (!canSubmit) {
    if (phase !== "active" || !teams?.open) return null;
    return (
      <a className="ac-primary" href={activityHref(props.code, teams)}>
        去组队
      </a>
    );
  }
  if (account.error)
    return (
      <p role="alert">
        暂时无法确认登录账号。
        <button type="button" className="ac-link" onClick={account.retry}>
          重新核对
        </button>
      </p>
    );
  if (!account.value) return <p role="status">正在确认登录账号…</p>;
  if (!userId) return <p role="alert">登录账号已变化，请刷新后再提交。</p>;
  if (!opened) return <StartSubmission state={state} />;
  if (outdated)
    return (
      <div className="ac-warning" role="alert">
        <p>队伍或作品已更新。请重新查看最新版本后再修改。</p>
        <button type="button" className="ac-link" onClick={close}>
          查看最新作品
        </button>
      </div>
    );
  return <ProjectEditor state={state} userId={userId} />;
}

function ProjectEditor({ state, userId }: { state: State; userId: string }) {
  const { team, selected, props, mixed, act, busy, close } = state;
  const personal = selected ? !selected.team_id : !team;
  return (
    <>
      {mixed && <h3>{personal ? "个人作品" : team?.name + " · 团队作品"}</h3>}
      <EntryForm
        userId={userId}
        teamId={team?.id ?? null}
        eventId={props.eventId}
        activityId={props.activity.id}
        initial={selected}
        act={act}
        busy={busy}
        close={close}
      />
    </>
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
  const { userId, team } = state;
  const write = entry.mine && state.canSubmit;
  return (
    <>
      {" "}
      {write && userId && (
        <Confirm
          key={[userId, team?.id, entry.updated_at].join("/")}
          label="撤回作品"
          disabled={busy}
          question={`撤回后本场成员将看不到“${entry.title}”和相关附件，确定撤回？`}
          onConfirm={() => void act("remove", withdrawal(team?.id, userId, entry), "作品已撤回")}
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
