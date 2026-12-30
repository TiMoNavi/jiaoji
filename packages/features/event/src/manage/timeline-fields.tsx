import { useState, type ReactNode } from "react";
import { PhaseLayout, PhasePeriod } from "@jiaoji/schema";
import type { EntryChoice } from "./entries-model";
import { Guidance, GuidanceOptions } from "./timeline-guidance";
import type { PeriodInput } from "./timeline-model";
import { layouts, periods } from "./timeline-options";

type FieldProps = {
  value: PeriodInput;
  change: (patch: Partial<PeriodInput>) => void;
  entries: EntryChoice[];
  untimed: boolean;
  impact?: number;
  blocked?: string;
  remove: () => void;
  children: ReactNode;
};

function Bounds({ value, change, untimed }: FieldProps) {
  if (untimed) return <small>本场由你手动切换步骤。</small>;
  return (
    <div className="org-stack">
      <div className="timeline-pair timeline-bounds">
        <label>
          开始时间
          <input
            type="datetime-local"
            value={value.starts_at}
            onChange={(e) => change({ starts_at: e.target.value })}
          />
        </label>
        <label>
          结束时间
          <input
            type="datetime-local"
            value={value.until}
            onChange={(e) => change({ until: e.target.value })}
          />
        </label>
      </div>
      <small>
        都留空时，由你手动切入。
        {value.period === "before" && "活动前可以只填结束时间。"}
        {value.period === "after" && "活动后可以只填开始时间。"}
      </small>
      {(value.starts_at || value.until) && (
        <button
          type="button"
          className="ap-link"
          onClick={() => change({ starts_at: "", until: "" })}
        >
          清空时间
        </button>
      )}
    </div>
  );
}

function Basic({ value, change }: FieldProps) {
  return (
    <>
      <div className="timeline-name">
        <label>
          名称
          <input
            required
            maxLength={20}
            value={value.label}
            onChange={(e) => change({ label: e.target.value })}
          />
        </label>
      </div>
      <label>
        参加者看到的一句话
        <input
          required
          maxLength={40}
          value={value.headline}
          onChange={(e) => change({ headline: e.target.value })}
        />
      </label>
    </>
  );
}

function Recommendation({ value, change }: FieldProps) {
  return (
    <div className="timeline-pair">
      <label>
        找人目标
        <input
          required
          maxLength={60}
          placeholder="例如，找可以一起做原型的伙伴"
          value={value.goal}
          onChange={(e) => change({ goal: e.target.value })}
        />
      </label>
      <label>
        属于
        <select
          value={value.period}
          onChange={(e) => change({ period: PhasePeriod.parse(e.target.value) })}
        >
          {PhasePeriod.options.map((key) => (
            <option key={key} value={key}>
              {periods[key]}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function DeleteStep({ blocked, value, remove }: FieldProps) {
  const [confirm, setConfirm] = useState(false);
  if (confirm && !blocked)
    return (
      <div className="timeline-confirm" role="group" aria-label="确认删除步骤">
        <strong>删除“{value.label}”？</strong>
        <p>只删除这一步安排，板块和已有记录都会保留。保存时间线后生效。</p>
        <div className="org-row">
          <button type="button" className="ev-ghost" onClick={() => setConfirm(false)}>
            先保留
          </button>
          <button type="button" className="timeline-delete" onClick={remove}>
            确认删除
          </button>
        </div>
      </div>
    );
  return (
    <div className="org-row">
      <button
        type="button"
        className="timeline-delete"
        disabled={!!blocked}
        onClick={() => setConfirm(true)}
      >
        删除这一步
      </button>
      {blocked && <small>{blocked}</small>}
    </div>
  );
}

function Extras({ value, entries, change }: FieldProps) {
  return (
    <details className="timeline-extras">
      <summary>推荐页设置和小步骤 · {value.guide.steps.length} 个小步</summary>
      <div className="org-stack">
        <label>
          推荐页布局
          <select
            disabled={value.period === "after"}
            value={value.period === "after" ? "review" : value.layout}
            onChange={(e) => change({ layout: PhaseLayout.parse(e.target.value) })}
          >
            {PhaseLayout.options.map((key) => (
              <option key={key} value={key}>
                {layouts[key]}
              </option>
            ))}
          </select>
        </label>

        <GuidanceOptions
          entries={entries}
          guide={value.guide}
          onChange={(guide) => change({ guide })}
        />
      </div>
    </details>
  );
}

export function TimelineFields(props: FieldProps) {
  const { value, impact, change, entries, children } = props;
  return (
    <div className="org-stack timeline-fields">
      {impact !== undefined && (
        <p className="timeline-warning">这一步正在进行。保存后，{impact} 位参加者会马上看到。</p>
      )}
      <Basic {...props} />
      <Bounds {...props} />
      <Guidance entries={entries} guide={value.guide} onChange={(guide) => change({ guide })} />
      <Recommendation {...props} />
      <Extras {...props} />
      <DeleteStep {...props} />
      {children}
    </div>
  );
}
