import { blockDefinition, type ActivityPresetIssue, type ActivityView } from "@jiaoji/schema";
import { brief, statusOf } from "./model";
import { toggleActivity, type PanelProps } from "./panel";

type ListProps = Omit<PanelProps, "create"> & {
  current?: ActivityView;
  issues?: readonly Pick<ActivityPresetIssue, "activity_id" | "message">[];
  missingAnchor?: string;
};

type RowProps = ListProps & { activity: ActivityView };

function forMembers(item: ActivityView) {
  return blockDefinition(item.kind).pages.includes("member");
}

function caption(items: ActivityView[], activity: ActivityView) {
  const same = items.filter((item) => item.title === activity.title);
  return same.length < 2 ? activity.title : activity.title + " · " + (same.indexOf(activity) + 1);
}

function explanation({ activity, clock }: RowProps, issue?: string) {
  // 准备提示也包括已关闭的关联来源，不能据此断定下游板块对参加者不可见。
  if (issue) return issue.split("，或先关闭")[0];
  const status = statusOf(activity, clock);
  return status === "已开放" ? brief(activity) : status + " · " + brief(activity);
}

function ModuleSwitch(props: RowProps & { title: string }) {
  const { activity, busy, title } = props;
  return (
    <button
      type="button"
      className="ec-switch"
      role="switch"
      aria-label={title + "启用"}
      aria-checked={activity.open}
      disabled={busy}
      onClick={() => void toggleActivity(props)}
    >
      <span />
    </button>
  );
}

function ModuleRow(props: RowProps) {
  const { activity, current, busy, issues, items, select } = props;
  const selected = current?.id === activity.id;
  const issue = activity.open && issues?.find((item) => item.activity_id === activity.id);
  const title = caption(items, activity);
  const custom = "icon" in activity.config && activity.config.icon;
  const icon = custom || blockDefinition(activity.kind).icon;
  const action = selected ? "编辑中" : issue ? "去填" : "编辑";
  return (
    <li data-selected={selected || undefined}>
      <button
        type="button"
        className="ec-module"
        aria-pressed={selected}
        disabled={busy}
        onClick={() => select(activity.id)}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d={icon} />
        </svg>
        <span>
          <strong>{title}</strong>
          <small>{explanation(props, issue ? issue.message : undefined)}</small>
        </span>
        <span className="ec-edit">{action}</span>
      </button>
      {!selected && !issue && <ModuleSwitch {...props} title={title} />}
    </li>
  );
}

function Group({ list, members }: { list: ListProps; members: boolean }) {
  const rows = list.items.filter((item) => forMembers(item) === members);
  if (!rows.length && !members) return null;
  const title = members ? "参加者能用的" : "仅主办方可用";
  return (
    <section className="ec-group">
      <header>
        <h2>{title}</h2>
        {members && rows.length > 0 && <span>关掉就隐藏入口</span>}
      </header>
      {rows.length ? (
        <ul className="ec-picker" aria-label={title}>
          {rows.map((activity) => (
            <ModuleRow {...list} key={activity.id} activity={activity} />
          ))}
        </ul>
      ) : (
        <p className="act-hint">还没给参加者添加板块。可以随时添加，不加也能办。</p>
      )}
    </section>
  );
}

export function ModuleList(props: ListProps) {
  return (
    <>
      {props.missingAnchor && (
        <p className="ec-note" id={props.missingAnchor} role="alert" tabIndex={-1}>
          找不到链接里的板块，可能已删除或链接有误。请从列表重新选择。
        </p>
      )}
      <Group list={props} members />
      <Group list={props} members={false} />
    </>
  );
}
