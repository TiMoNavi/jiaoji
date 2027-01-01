"use client";

import { CloudState } from "@jiaoji/web-kit/sky";
import { ACTIVITY_KINDS, ACTIVITY_LIMIT, blockDefinition } from "@jiaoji/schema";
import type { ActivityView, CreateActivity, OwnedEvent, PhaseSchedule } from "@jiaoji/schema";
import { Activity, useState } from "react";
import { ModulePermissions } from "./manage/module-permissions";
import { useActivities } from "./activity-api";
import { MemberRevision, useManagedReads, type ActivityUpdates } from "./manage/live";
import { Feedback, useNow, useRead, useWrite } from "./manage/commands";
import { activityPath, request } from "./manage/network";
import { labels } from "./manage/model";
import { ModuleList } from "./manage/module-list";
import { useSelection } from "./manage/selection";
import { ActivityPanel, type PanelProps } from "./manage/panel";
import "./manage/dashboard.css";
import "./manage/forms.css";

type Props = ActivityUpdates & {
  eventId: string;
  onChange?: () => void;
  event?: OwnedEvent;
  schedule?: PhaseSchedule;
  issues?: readonly { activity_id: string; message: string }[];
};

function useManager(props: Props) {
  const { eventId } = props;
  const list = useActivities(eventId);
  const canManage = list.role === "organizer";
  useManagedReads(props, list.load, canManage ? list.items : null);
  const {
    owned,
    plan,
    issues,
    refresh,
    notify,
    error: detailsError,
  } = useContextData(props, !!list.items && canManage);
  const ready = !!list.items && (!canManage || !!(owned && plan));
  const write = useWrite(list.load, notify);
  const selection = useSelection(ready && canManage ? list.items : null);
  const clock = useEventClock(owned, plan);
  const create = moduleCreator(eventId, write, selection.select);
  const retry = () => {
    void list.load();
    refresh();
  };
  const error = list.error || detailsError;
  const items = list.items ?? [];
  return {
    eventId,
    clock,
    write,
    items,
    ...selection,
    create,
    ready,
    error,
    retry,
    canManage,
    issues,
  };
}

type Manager = ReturnType<typeof useManager>;

export function ActivityManager(props: Props) {
  return (
    <MemberRevision.Provider value={props.enrollment}>
      <ManagerContent key={props.eventId} {...props} />
    </MemberRevision.Provider>
  );
}

function ManagerContent(props: Props) {
  const manager = useManager(props);
  const { error, retry, ready, canManage, write } = manager;
  return (
    <section
      id="event-activities"
      className="act-manage event-control"
      aria-label="现场板块"
      tabIndex={-1}
    >
      {error && (
        <CloudState compact className="ec-note" role="alert">
          {error}{" "}
          <button type="button" className="ap-link" onClick={retry}>
            重新加载
          </button>
        </CloudState>
      )}
      {!error && !ready && (
        <CloudState compact role="status" pose="find">
          正在核对本场板块…
        </CloudState>
      )}
      {ready && !canManage && (
        <CloudState compact role="alert">
          只有主办方和管理员可以修改现场板块。请返回活动主页。
        </CloudState>
      )}
      {ready && canManage && (
        <Activity mode={error ? "hidden" : "visible"}>
          <Controls manager={manager} />
        </Activity>
      )}
      <Feedback write={write} />
    </section>
  );
}

function Controls({ manager }: { manager: Manager }) {
  const { current, issues, write, select, missingAnchor } = manager;
  const panel: PanelProps = {
    ...manager,
    busy: write.busy,
    run: write.run,
    select: (id) => {
      write.clear();
      select(id);
    },
  };
  return (
    <div className="ec-layout">
      <div className="ec-navigation">
        <ModuleList {...panel} current={current} issues={issues} missingAnchor={missingAnchor} />
        <AddModule manager={manager} />
      </div>
      {current && (
        <ActivityPanel
          key={current.id}
          {...panel}
          activity={current}
          problems={
            issues
              ?.filter((issue) => issue.activity_id === current.id)
              .map((issue) => issue.message) ?? []
          }
        />
      )}
    </div>
  );
}

function AddModule({ manager }: { manager: Manager }) {
  const { write, items, create } = manager;
  const [kind, setKind] = useState<keyof typeof labels>(ACTIVITY_KINDS[0]);
  const [title, setTitle] = useState("");
  const count = items.filter((item) => item.kind === kind).length;
  const suggested = labels[kind] + (count ? ` ${count + 1}` : "");
  async function add(form: HTMLFormElement) {
    if (!(await create({ kind, title: title.trim() || suggested, open: false }))) return;
    setTitle("");
    form.closest("details")?.removeAttribute("open");
  }
  return (
    <details className="ec-disclosure ec-new">
      <summary>加一个</summary>
      <form
        className="ec-stack"
        onSubmit={(e) => {
          e.preventDefault();
          void add(e.currentTarget);
        }}
      >
        <p className="act-hint">
          已启用 {items.filter((item) => item.open).length} / {items.length} 个板块
        </p>
        <NewFields {...{ kind, setKind, title, setTitle, count, suggested }} />
        <ModulePermissions kind={kind} />
        {items.length >= ACTIVITY_LIMIT ? (
          <p role="status">本场已达到 {ACTIVITY_LIMIT} 个板块上限。</p>
        ) : (
          <button disabled={write.busy} type="submit" className="ev-primary">
            添加{labels[kind]}
          </button>
        )}
      </form>
    </details>
  );
}

function useEventClock(owned?: OwnedEvent, plan?: PhaseSchedule) {
  const now = useNow();
  const end = owned?.info.ends_at;
  const clock = {
    now,
    zone: plan?.time_zone ?? "Asia/Shanghai",
    draft: owned?.status === "draft",
    startsAt: owned?.info.starts_at,
    ended: !!plan?.ended || !!(end && Date.parse(end) <= now),
  };
  return clock;
}

function moduleCreator(
  eventId: string,
  write: ReturnType<typeof useWrite>,
  select: (id: string) => void,
) {
  const create = async (input: CreateActivity) => {
    let id = "";
    const saved = await write.run(async () => {
      const item = await request<ActivityView>(activityPath(eventId), "POST", input);
      id = item.id;
    });
    if (saved) select(id);
    return saved;
  };
  return create;
}

type NewFieldsProps = {
  kind: keyof typeof labels;
  setKind: (kind: keyof typeof labels) => void;
  title: string;
  setTitle: (title: string) => void;
  count: number;
  suggested: string;
};

function NewFields({ kind, setKind, title, setTitle, count, suggested }: NewFieldsProps) {
  const definition = blockDefinition(kind);
  return (
    <>
      <label>
        类型
        <select value={kind} onChange={(e) => setKind(e.target.value as keyof typeof labels)}>
          {Object.entries(labels).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {!definition.automation && !definition.external && (
        <p className="act-hint">{definition.description}添加后默认关闭。</p>
      )}
      <label>
        板块名称
        <input
          maxLength={30}
          placeholder={suggested}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      {count > 0 && (
        <p className="act-hint">
          已有 {count} 个{labels[kind]}板块。新板块会单独记录。
        </p>
      )}
    </>
  );
}

function useContextData({ eventId, event, schedule, issues, onChange }: Props, enabled: boolean) {
  const root = `/events/${eventId}`;
  const details = useRead<OwnedEvent>(enabled && !event ? root : null);
  const phases = useRead<PhaseSchedule>(enabled && !schedule ? root + "/phases" : null);
  const setup = useRead<Pick<Props, "issues">>(
    enabled && !event && !issues ? root + "/setup" : null,
  );
  const refresh = () => {
    if (!event) details.retry();
    if (!schedule) phases.retry();
    if (!event && !issues) setup.retry();
  };
  return {
    notify: () => {
      if (!event && !issues) setup.retry();
      onChange?.();
    },
    owned: event ?? details.value,
    plan: schedule ?? phases.value,
    issues: issues ?? setup.value?.issues,
    error: details.error || phases.error || setup.error,
    refresh,
  };
}
