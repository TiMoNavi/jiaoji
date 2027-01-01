import { useState, type ReactNode } from "react";
import { ActivityIcon } from "./activity-icon";
import { SkyImage } from "@jiaoji/web-kit/sky";
import type { ActivityView } from "@jiaoji/schema";
import { displayTime, stageOf, parseGaps, type Stage } from "./activity-state";
import type { MemberContext } from "./activity-types";

type HeadingProps = Pick<MemberContext, "ended" | "timeZone"> & {
  activity: ActivityView;
  summary: ReactNode;
  status?: string;
};
const labels: Record<Stage, string> = {
  active: "开放中",
  upcoming: "未开始",
  ended: "活动已结束",
  past: "已截止",
  closed: "已关闭",
};

function timing({ activity, timeZone }: HeadingProps, phase: Stage) {
  const { config } = activity;
  if (phase === "upcoming" && "opens_at" in config && config.opens_at)
    return displayTime(config.opens_at, timeZone) + " 开放";
  if (phase === "active" && "closes_at" in config && config.closes_at)
    return displayTime(config.closes_at, timeZone) + " 截止";
  return null;
}
export function Heading(props: HeadingProps) {
  const { activity, summary, status, ended } = props;
  const stage = stageOf(activity, ended);
  const time = timing(props, stage);
  return (
    <header className="ac-intro sky-surface" data-active={stage === "active"}>
      <div className="ac-caption">
        <div className="ac-title">
          <h2>{activity.title}</h2>
          <span className="ac-badge" data-active={stage === "active"}>
            {status ?? labels[stage]}
          </span>
        </div>
        {time && <p className="ac-time">{time}</p>}
        {summary && <p>{summary}</p>}
      </div>
      <div className="ac-islet sky-float">
        <SkyImage name={stage === "active" ? "isle-base" : "isle-dim"} />
        <ActivityIcon activity={activity} />
      </div>
    </header>
  );
}
export function Gaps({ gaps }: { gaps: string[] }) {
  if (!gaps.length) return null;
  return (
    <ul className="ac-gaps" aria-label="缺口">
      {gaps.map((gap) => (
        <li key={gap}>{gap}</li>
      ))}
    </ul>
  );
}
export function GapInput({
  value,
  onChange,
  hint,
}: {
  value: string;
  onChange: (v: string) => void;
  hint: string;
}) {
  const { error } = parseGaps(value);
  return (
    <label className="ac-field">
      <span>
        缺口 <small>可选</small>
      </span>
      <textarea
        rows={2}
        placeholder={hint}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
      />
      {error ? (
        <span className="ac-error" role="alert">
          {error}
        </span>
      ) : (
        <small>用逗号或换行分开，最多 8 个，每个不超过 30 字。</small>
      )}
    </label>
  );
}
type ConfirmProps = { label: string; question: string; disabled?: boolean; onConfirm: () => void };
export function Confirm({ label, question, disabled, onConfirm }: ConfirmProps) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button type="button" className="ac-link" disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  return (
    <div className="ac-confirm" role="group" aria-label={label}>
      <p>{question}</p>
      <div className="ac-actions">
        <button
          type="button"
          className="ac-danger"
          disabled={disabled}
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
        >
          确认{label}
        </button>
        <button type="button" className="ac-link" onClick={() => setAsking(false)}>
          取消
        </button>
      </div>
    </div>
  );
}
export function Management({
  eventId,
  activityId,
  children,
}: {
  eventId: string;
  activityId: string;
  children: ReactNode;
}) {
  return (
    <a className="ac-link" href={`/organizer/${eventId}#event-activity-${activityId}`}>
      {children}
    </a>
  );
}
