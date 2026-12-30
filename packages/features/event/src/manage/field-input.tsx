import { JOIN_POLICIES, joinOptions } from "@jiaoji/schema";

import { fieldLabels, entryModes, type Field, type EditState } from "./field-model";

export type FieldProps = {
  name: Field;
  form: EditState;
  set: <K extends keyof EditState>(key: K, value: EditState[K]) => void;
  blocked: string;
};

function FixedTime({ form, set }: FieldProps) {
  return (
    <>
      <label>
        开始时间
        <input
          type="datetime-local"
          value={form.starts}
          onChange={(e) => set("starts", e.target.value)}
        />
      </label>
      <label>
        结束时间
        <input
          type="datetime-local"
          value={form.ends}
          onChange={(e) => set("ends", e.target.value)}
        />
      </label>
    </>
  );
}
function Timing(props: FieldProps) {
  const { form, set } = props;
  const mode = form.time_pending ? "pending" : form.untimed ? "manual" : "fixed";
  function choose(value: string) {
    set("time_pending", value === "pending");
    set("untimed", value === "manual");
  }
  return (
    <>
      <label>
        活动时间
        <select className="ap-select" value={mode} onChange={(e) => choose(e.target.value)}>
          <option value="fixed">按北京时间填写</option>
          <option value="pending">时间待定</option>
          <option value="manual">不设时间，手动推进</option>
        </select>
      </label>
      {mode === "fixed" ? (
        <FixedTime {...props} />
      ) : (
        <p className="ap-hint">
          {mode === "pending"
            ? "保持报名中，定下时间后会通知已报名的人。"
            : "活动发布后就开始。由你切换步骤和结束活动。"}
        </p>
      )}
    </>
  );
}
function Capacity(props: FieldProps) {
  const { form, set } = props;
  return (
    <>
      <label>
        最多能来多少人
        <input
          type="number"
          value={form.capacity}
          onChange={(e) => set("capacity", e.target.value)}
          min={1}
          max={5000}
          placeholder="不限"
        />
      </label>
      {form.capacity && (
        <>
          <label className="org-check">
            <input
              type="checkbox"
              checked={form.waitlist_enabled}
              onChange={(e) => set("waitlist_enabled", e.target.checked)}
            />
            满了排候补
          </label>
          <small>
            活动开始前，有人退出或名额增加时按排队顺序递补。开始后可手动递补。名单直通不受人数限制。
          </small>
        </>
      )}
    </>
  );
}
function Admission({ form, set, blocked }: FieldProps) {
  return (
    <>
      {JOIN_POLICIES.map((policy) => (
        <label className="org-check" key={policy}>
          <input
            type="radio"
            name="join"
            checked={form.join_policy === policy}
            disabled={policy === "roster" && !!blocked}
            onChange={() => set("join_policy", policy)}
          />
          <span>
            <b>{joinOptions[policy].label}</b>
            <small>
              {joinOptions[policy].hint} · 按钮显示“{joinOptions[policy].button}”
            </small>
          </span>
        </label>
      ))}
      {blocked && (
        <small>
          {blocked}{" "}
          <a className="ap-link" href="#event-roster">
            核对名单
          </a>
        </small>
      )}
    </>
  );
}
function Enrollment(props: FieldProps) {
  const { name, form, set } = props;
  if (name === "join_policy") return <Admission {...props} />;
  if (name === "capacity") return <Capacity {...props} />;
  if (name === "registration_paused")
    return (
      <>
        <label className="org-check">
          <input
            type="checkbox"
            checked={form.registration_paused}
            onChange={(e) => set("registration_paused", e.target.checked)}
          />
          暂停普通报名
        </label>
        <small>不影响已经报名的人。名单直通仍可用，可在名单里调整用途。</small>
      </>
    );
  if (name === "join_deadline")
    return (
      <>
        <label>
          报名截止时间（北京时间）
          <input
            type="datetime-local"
            value={form.join_deadline}
            onChange={(e) => set("join_deadline", e.target.value)}
          />
        </label>
        <button type="button" className="ap-link" onClick={() => set("join_deadline", "")}>
          不设截止
        </button>
      </>
    );
  return <Competition {...props} />;
}

function Competition({ form, set }: FieldProps) {
  return (
    <>
      {Object.entries(entryModes).map(([key, value]) => (
        <label key={key} className="org-check">
          <input
            type="radio"
            name="entry"
            checked={form.competition_entry === key}
            onChange={() => set("competition_entry", key as keyof typeof entryModes)}
          />
          {value}
        </label>
      ))}
    </>
  );
}

function Multiline({ name, form, set }: FieldProps & { name: "description" | "notes" }) {
  return (
    <label>
      {name === "description" ? "活动介绍（选填）" : "一行一条，最多 8 条"}
      <textarea
        className="ap-textarea"
        rows={6}
        maxLength={name === "description" ? 2000 : undefined}
        value={form[name]}
        onChange={(e) => set(name, e.target.value)}
      />
    </label>
  );
}

type PairList<K extends string> = {
  rows: Record<K, string>[];
  columns: { key: K; label: string; max: number }[];
  limit: number;
  empty: Record<K, string>;
  change: (rows: Record<K, string>[]) => void;
};

function Pairs<K extends string>({ rows, columns, limit, empty, change }: PairList<K>) {
  function edit(index: number, key: K, text: string) {
    change(rows.map((row, i) => (i === index ? { ...row, [key]: text } : row)));
  }
  function remove(index: number) {
    change(rows.filter((_, i) => i !== index));
  }
  return (
    <>
      {rows.map((row, index) => (
        <div key={index} className="ap-row">
          {columns.map(({ key, label, max }) => (
            <input
              key={key}
              placeholder={label}
              aria-label={label + " " + (index + 1)}
              maxLength={max}
              value={row[key]}
              onChange={(e) => edit(index, key, e.target.value)}
            />
          ))}
          <button className="ap-link" type="button" onClick={() => remove(index)}>
            删除
          </button>
        </div>
      ))}
      {rows.length < limit && (
        <button type="button" className="ap-link" onClick={() => change([...rows, empty])}>
          ＋ 添加一条
        </button>
      )}
    </>
  );
}

function Repeating({ form, set, name }: FieldProps) {
  if (name === "highlights")
    return (
      <Pairs
        rows={form.highlights}
        empty={{ title: "", text: "" }}
        limit={4}
        columns={[
          { key: "title", label: "亮点", max: 20 },
          { key: "text", label: "一句说明", max: 80 },
        ]}
        change={(rows) => set("highlights", rows)}
      />
    );
  return (
    <>
      <Pairs
        rows={form.agenda}
        empty={{ time: "", title: "" }}
        limit={12}
        columns={[
          { key: "time", label: "时间", max: 30 },
          { key: "title", label: "做什么", max: 60 },
        ]}
        change={(rows) => set("agenda", rows)}
      />
      <small>安排只作介绍。如需分场签到，请在现场的日程板块添加环节。</small>
    </>
  );
}

const textLimits = {
  title: 40,
  subtitle: 60,
  keywords: undefined,
  organizer_name: 40,
  fee: 30,
  audience: 200,
  location: 80,
};
export function FieldInput(props: FieldProps) {
  const { name, form, set } = props;
  switch (name) {
    case "time":
      return <Timing {...props} />;
    case "description":
    case "notes":
      return <Multiline {...props} name={name} />;
    case "highlights":
    case "agenda":
      return <Repeating {...props} name={name} />;
    case "join_policy":
    case "capacity":
    case "registration_paused":
    case "join_deadline":
    case "competition_entry":
      return <Enrollment {...props} />;
    default:
      return (
        <>
          <label>
            {fieldLabels[name]}
            <input
              value={form[name]}
              onChange={(e) => set(name, e.target.value)}
              maxLength={textLimits[name]}
            />
          </label>
          {name === "location" && (
            <button type="button" className="ap-link" onClick={() => set("location", "地点待定")}>
              还没定
            </button>
          )}
          {name === "audience" && <small>只给 AI 用来做访谈和推荐，不会公开展示。</small>}
          {name === "keywords" && <small>最多 4 个，用空格分开。</small>}
        </>
      );
  }
}
