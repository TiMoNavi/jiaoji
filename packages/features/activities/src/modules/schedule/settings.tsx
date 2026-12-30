import { blockDefinition, type CreateActivity, type ScheduleItem } from "@jiaoji/schema";
import { useState } from "react";
import { newId } from "../../activity-api";
import { useEntryFiles } from "../../activity-files";
import { scheduleWithFiles, withdrawsHandouts } from "../../handouts";
import { Handouts, withdrawalWarning } from "../../manage/handouts";
import type { Checkin, Run, Schedule } from "../../activity-types";
import { fieldValue, isoValue, stamp, type EventClock } from "../../manage/clock";
import { checkinPlan, sessionPatch, sessionGateKind } from "../../manage/model";
import { patchActivity } from "../../manage/network";

type Props = {
  eventId: string;
  activity: Schedule;
  gates: Checkin[];
  clock: EventClock;
  run: Run;
  busy: boolean;
  select: (id: string) => void;
  create: (input: CreateActivity) => Promise<boolean>;
};

function draftFor(clock: EventClock, source?: ScheduleItem) {
  return {
    title: source?.title ?? "",
    starts_at: fieldValue(source?.starts_at ?? clock.startsAt, clock.zone),
    ends_at: fieldValue(source?.ends_at, clock.zone),
    track: source?.track ?? "",
    location: source?.location ?? "",
    speaker: source?.speaker ?? "",
    description: source?.description ?? "",
  };
}

type Draft = ReturnType<typeof draftFor>;

function toScheduleItem(draft: Draft, zone: string, source?: ScheduleItem): ScheduleItem {
  const starts_at = isoValue(draft.starts_at, zone, source?.starts_at);
  const ends_at = isoValue(draft.ends_at, zone, source?.ends_at);
  if (!draft.title.trim() || !starts_at) throw new Error("请填写环节名称和开始时间");
  if (ends_at && Date.parse(ends_at) <= Date.parse(starts_at))
    throw new Error("结束时间要晚于开始时间");
  return {
    id: source?.id ?? newId(),
    starts_at,
    ends_at,
    title: draft.title.trim(),
    track: draft.track.trim(),
    location: draft.location.trim(),
    speaker: draft.speaker.trim(),
    description: draft.description.trim(),
  };
}

export function ScheduleEditor(props: Props) {
  const { activity, busy } = props;
  const [editing, setEditing] = useState<{ item?: ScheduleItem }>();
  const items = activity.config.items;
  const tracks = [...new Set(items.map((item) => item.track).filter(Boolean))];
  const close = () => setEditing(undefined);
  return (
    <div className="ec-stack">
      <div className="ec-heading">
        <h4>
          {items.length} 个环节 · {tracks.length || 1} 个会场
        </h4>
        {!editing && (
          <button
            className="ev-primary"
            type="button"
            disabled={busy || items.length >= 100}
            onClick={() => setEditing({})}
          >
            添加环节
          </button>
        )}
      </div>
      {editing ? (
        <SessionForm {...props} source={editing.item} close={close} />
      ) : !items.length ? (
        <p className="act-hint">先填第一个环节。开始时间相同的环节可安排在不同会场。</p>
      ) : (
        <Timeline {...props} tracks={tracks} edit={(item) => setEditing({ item })} />
      )}
    </div>
  );
}

function SessionRow(props: RowProps) {
  const {
    item,
    clock: { zone },
  } = props;
  return (
    <li>
      <time dateTime={item.starts_at}>
        {stamp(item.starts_at, zone)}
        {item.ends_at && " – " + stamp(item.ends_at, zone)}
      </time>
      <strong>{item.title}</strong>
      <span>{[item.track, item.location, item.speaker].filter(Boolean).join(" · ")}</span>
      {item.description && <p>{item.description}</p>}
      <SessionActions {...props} />
      <Handouts {...props} />
    </li>
  );
}

type RowProps = Props & {
  item: ScheduleItem;
  edit: () => void;
  files: ReturnType<typeof useEntryFiles>;
};
function SessionActions(props: RowProps) {
  const { activity, gates, item, run, eventId, busy, edit } = props;
  const plan = checkinPlan(gates, activity, item);
  const linked = plan.kind === "existing";
  const remove = () => {
    const warning = withdrawsHandouts(activity, item)
      ? "同时撤回讲者资料授权。" + withdrawalWarning
      : "这个环节会从日程中移除。";
    if (!window.confirm(`删除“${item.title}”？${warning}`)) return;
    const items = activity.config.items.filter((other) => other.id !== item.id);
    void run(() => patchActivity(eventId, activity, { config: { items } }));
  };
  return (
    <>
      <div className="act-add">
        <button type="button" className="ap-link" onClick={edit} disabled={busy}>
          编辑环节
        </button>
        <button
          type="button"
          className="ev-ghost"
          disabled={busy || (plan.kind === "new" && !sessionGateKind())}
          onClick={() => void manageGate(props, item)}
        >
          {linked ? `查看签到${plan.activity.open ? "" : "（已关闭）"}` : "设置分场签到"}
        </button>
        {!linked && (
          <button type="button" className="ap-link ec-danger" disabled={busy} onClick={remove}>
            删除环节
          </button>
        )}
      </div>
      {linked && <small>先解除分场签到关联才能删除环节。</small>}
    </>
  );
}

async function manageGate(
  { activity, gates, select, run, eventId, create }: Props,
  item: ScheduleItem,
) {
  const plan = checkinPlan(gates, activity, item);
  if (plan.kind === "existing") return select(plan.activity.id);
  const title = [item.track, item.title].filter(Boolean).join(" · ").slice(0, 27) + "签到";
  if (plan.kind === "new") {
    const kind = sessionGateKind();
    if (!kind) return;
    if (!window.confirm(`为“${item.title}”单独添加签到板块？名单按环节记录，设置好后再手动开放。`))
      return;
    return create({
      kind,
      title,
      open: false,
      links: { sessions: activity.id },
      config: { item_id: item.id },
    });
  }
  if (!window.confirm(`将“${plan.activity.title}”用于“${item.title}”的分场签到？`)) return;
  const changes = sessionPatch(plan.activity, activity.id + ":" + item.id);
  if (plan.activity.title === blockDefinition(plan.activity.kind).title)
    Object.assign(changes, { title });
  const saved = await run(() => patchActivity(eventId, plan.activity, changes));
  if (saved) select(plan.activity.id);
}

type FormProps = Props & { source?: ScheduleItem; close: () => void };

function SessionForm(props: FormProps) {
  const { activity, busy, clock, source, close } = props;
  const [draft, setDraft] = useState(() => draftFor(clock, source));
  const current = activity.config.items.find((item) => item.id === source?.id);
  const stale = source && JSON.stringify(source) !== JSON.stringify(current);
  const withdraw = withdrawsHandouts(activity, source, draft);

  return (
    <form
      className="ec-stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && !stale) void saveSession(props, draft, withdraw);
      }}
    >
      <p className="act-hint">活动时区 · {clock.zone}。分会场可以同时开始。</p>
      <SessionFields draft={draft} setDraft={setDraft} />
      {stale && <p role="alert">其他人已修改或删除此环节。请取消并重新打开。</p>}
      {withdraw && (
        <p className="ec-note">更改环节名称或主讲人会撤回资料授权。{withdrawalWarning}</p>
      )}
      <div className="act-add">
        <button
          className="ev-primary"
          type="submit"
          disabled={busy || stale || !draft.title.trim() || !draft.starts_at}
        >
          保存环节
        </button>
        <button className="ev-ghost" type="button" disabled={busy} onClick={close}>
          取消
        </button>
      </div>
    </form>
  );
}

async function saveSession(
  { activity, eventId, clock, source, close, run }: FormProps,
  draft: Draft,
  withdraw: boolean,
) {
  if (withdraw && !window.confirm("保存后会撤回该环节的讲者资料授权。" + withdrawalWarning)) return;
  const saved = await run(async () => {
    const next = toScheduleItem(draft, clock.zone, source);
    const items = activity.config.items.filter((item) => item.id !== next.id);
    await patchActivity(eventId, activity, { config: { items: [...items, next] } });
  });
  if (saved) close();
}

function SessionFields({ draft, setDraft }: { draft: Draft; setDraft: (draft: Draft) => void }) {
  function input(name: keyof Draft, label: string, type = "text", max = 60) {
    return (
      <label>
        {label}
        <input
          type={type}
          maxLength={max}
          value={draft[name]}
          required={name === "title" || name === "starts_at"}
          onChange={(event) => setDraft({ ...draft, [name]: event.target.value })}
        />
      </label>
    );
  }
  return (
    <>
      <div className="act-form">
        {input("title", "环节名称")}
        {input("track", "会场（选填）", "text", 30)}
        {input("starts_at", "开始时间", "datetime-local")}
        {input("ends_at", "结束时间（选填）", "datetime-local")}
        {input("location", "地点（选填）")}
        {input("speaker", "主讲人（选填）")}
      </div>
      <label>
        环节说明（选填）
        <textarea
          maxLength={200}
          value={draft.description}
          rows={3}
          onChange={(event) => setDraft({ ...draft, description: event.target.value })}
        />
      </label>
    </>
  );
}

type TimelineProps = Props & { tracks: string[]; edit: (item: ScheduleItem) => void };
function Timeline(props: TimelineProps) {
  const { activity, clock, tracks, edit } = props;
  const [track, setTrack] = useState("");
  const files = useEntryFiles(
    props.eventId,
    scheduleWithFiles(activity, clock.draft),
    activity.data,
  );
  const items = [...activity.config.items].sort(
    (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at),
  );
  const filter = tracks.includes(track) ? track : "";
  const visible = items.filter((item) => !filter || item.track === filter);
  return (
    <>
      <p className="act-hint">
        按 {clock.zone} 排列。日程开启时，改期、换厅会通知已收藏该环节的成员。
        {clock.draft && "发布活动后可添加已获授权的讲者资料。"}
      </p>
      {tracks.length > 0 && (
        <label>
          筛选会场
          <select value={filter} onChange={(e) => setTrack(e.target.value)}>
            <option value="">全部会场</option>
            {tracks.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      )}
      <ol className="ec-sessions">
        {visible.map((item) => (
          <SessionRow {...props} key={item.id} item={item} files={files} edit={() => edit(item)} />
        ))}
      </ol>
    </>
  );
}
