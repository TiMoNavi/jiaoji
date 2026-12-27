import type { ActivityView, CreateActivity } from "@jiaoji/schema";
import { useDraft, Discard } from "./commands";
import type { Board, Checkin, Run, Schedule, Team } from "../activity-types";
import { ContestSettings } from "../contest/settings";
import { LotterySettings } from "../play/lottery-settings";
import { TasksSettings } from "../play/task-settings";
import { CheckinBoard } from "./checkin";
import type { EventClock } from "./clock";
import { labels, statusOf } from "./model";
import { activityPath, patchActivity, request } from "./network";
import { BoardSettings, TeamSettings } from "./projects";
import { ScheduleEditor } from "./schedule";
import { TimeWindow } from "./time";

export type PanelProps = {
  items: ActivityView[];
  clock: EventClock;
  eventId: string;
  run: Run;
  busy: boolean;
  select: (id: string) => void;
  create: (input: CreateActivity) => Promise<boolean>;
};

type Current = PanelProps & { activity: ActivityView; problems: string[] };

export function ActivityPanel(props: Current) {
  const { activity, busy, run, eventId, clock, problems } = props;
  const toggle = () => run(() => patchActivity(eventId, activity, { open: !activity.open }));
  return (
    <fieldset
      disabled={busy}
      aria-busy={busy}
      id={"event-activity-" + activity.id}
      className="ec-panel"
      tabIndex={-1}
      aria-label={activity.title + "设置"}
    >
      <header className="ec-heading">
        <div>
          <small>
            {labels[activity.kind]} · {statusOf(activity, clock)}
          </small>
          <h3>{activity.title}</h3>
        </div>
        <button type="button" className="ev-ghost" disabled={busy} onClick={() => void toggle()}>
          {activity.open ? "关闭板块" : "重新开放"}
        </button>
      </header>
      {problems.length > 0 && (
        <div className="ec-note">
          {problems.map((problem) => (
            <p key={problem}>{problem}</p>
          ))}
        </div>
      )}
      <Connections {...props} />
      <TimeWindow {...props} />
      <ModuleSettings {...props} />
      <MoreSettings {...props} />
    </fieldset>
  );
}

function Connections({ activity, items, select, busy }: Current) {
  const linked = items.filter((item) => Object.values(activity.links).includes(item.id));
  if (!linked.length) return null;
  return (
    <div className="act-add">
      <small>已接入</small>
      {linked.map((source) => (
        <button
          key={source.id}
          disabled={busy}
          type="button"
          className="ap-link"
          onClick={() => select(source.id)}
        >
          {source.title}
          {!source.open && "（已关闭）"}
        </button>
      ))}
    </div>
  );
}

function ModuleSettings(props: Current) {
  const { items, activity, eventId, run, busy, clock, select, create } = props;
  const shared = { eventId, run, busy, clock };
  switch (activity.kind) {
    case "schedule": {
      const gates = items.filter((item): item is Checkin => item.kind === "checkin");
      return (
        <ScheduleEditor
          {...shared}
          activity={activity}
          gates={gates}
          select={select}
          create={create}
        />
      );
    }
    case "checkin": {
      const schedules = items.filter((item): item is Schedule => item.kind === "schedule");
      return <CheckinBoard {...shared} activity={activity} schedules={schedules} />;
    }
    case "team":
      return <TeamSettings {...shared} activity={activity} />;
    case "board": {
      const teams = items.filter((item): item is Team => item.kind === "team");
      return <BoardSettings {...shared} activity={activity} teams={teams} />;
    }
    case "contest": {
      const boards = items.filter((item): item is Board => item.kind === "board");
      return <ContestSettings {...shared} activity={activity} boards={boards} />;
    }
    case "tasks":
    case "lottery":
      return <PlaySettings {...props} activity={activity} />;
  }
}

function MoreSettings(props: Current) {
  return (
    <details className="ec-disclosure">
      <summary>重命名或删除板块</summary>
      <div className="ec-stack">
        <RenameBoard {...props} />
        <RemoveBoard {...props} />
      </div>
    </details>
  );
}

function RenameBoard({ activity, eventId, busy, run }: Current) {
  const form = useDraft(activity.title);
  const title = form.draft;
  const save = async () => {
    if (form.stale || !form.changed || !title.trim()) return;
    const saved = await run(() => patchActivity(eventId, activity, { title: title.trim() }));
    if (saved) form.reset();
  };
  return (
    <form
      className="ec-stack"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label>
        板块名称
        <input
          required
          maxLength={30}
          value={title}
          onChange={(e) => form.change(e.target.value)}
        />
      </label>
      <div className="act-add">
        <button
          className="ev-ghost"
          type="submit"
          disabled={busy || form.stale || !title.trim() || !form.changed}
        >
          保存名称
        </button>
        {form.changed && <Discard stale={form.stale} reset={form.reset} />}
      </div>
    </form>
  );
}

type PlayProps = PanelProps & { activity: Extract<ActivityView, { kind: "tasks" | "lottery" }> };
function PlaySettings({ activity, items, eventId, run, busy, clock }: PlayProps) {
  const shared = { eventId, run, busy, clock };
  const patch = (change: Record<string, unknown>) =>
    run(() => patchActivity(eventId, activity, change));
  if (activity.kind === "tasks") {
    return (
      <TasksSettings {...shared} activity={activity} onSaveConfig={(config) => patch({ config })} />
    );
  }
  return (
    <LotterySettings
      {...shared}
      activity={activity}
      onSave={patch}
      checkins={items.filter((item) => item.kind === "checkin")}
      taskLists={items.filter((item) => item.kind === "tasks")}
    />
  );
}

function RemoveBoard({ items, activity, run, eventId, busy }: Current) {
  const dependent = items.find((item) => Object.values(item.links).includes(activity.id));
  function remove() {
    if (
      !window.confirm(
        `删除“${activity.title}”和里面的记录、附件？这项操作无法撤回。只想暂停时请关闭板块。`,
      )
    )
      return;
    void run(() => request(activityPath(eventId, activity.id), "DELETE"));
  }
  return (
    <div>
      <button
        className="ap-link ec-danger"
        type="button"
        disabled={busy || !!dependent}
        onClick={remove}
      >
        删除板块
      </button>
      {dependent && (
        <p className="act-hint">“{dependent.title}”正在使用这个板块，断开关联后才能删除。</p>
      )}
    </div>
  );
}
