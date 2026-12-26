import { Input, Label } from "./controls";
import { useId } from "react";
import type { ReactNode } from "react";
import type { FormState } from "./form-state";
import { PolicyOptions } from "./enrollment-rules";

export const KINDS = [
  ["hackathon", "黑客松"],
  ["academic", "学术会议"],
  ["casual", "休闲局"],
  ["forum", "论坛 / 行业会"],
  ["custom", "其他"],
] as const;

function Field({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="ap-field">
      <Label htmlFor={id}>
        {label}
        {required && <span className="ap-required">必填</span>}
      </Label>
      {children(id)}
      {hint && <p className="ap-hint">{hint}</p>}
    </div>
  );
}

type FormFields = {
  form: FormState;
  set: <K extends keyof FormState>(key: K, value: FormState[K]) => void;
};

type TextFieldProps = FormFields & {
  name:
    | "title"
    | "location"
    | "organizer_name"
    | "capacity"
    | "fee"
    | "audience"
    | "subtitle"
    | "keywords"
    | "starts"
    | "ends";
  label: string;
  required?: boolean;
  hint?: string;
  placeholder?: string;
  maxLength?: number;
  type?: "number" | "datetime-local";
  min?: number;
  max?: number;
};

export function TextField({ form, set, name, label, required, hint, ...input }: TextFieldProps) {
  return (
    <Field label={label} required={required} hint={hint}>
      {(id) => (
        <Input id={id} value={form[name]} {...input} onChange={(e) => set(name, e.target.value)} />
      )}
    </Field>
  );
}

export function DescriptionField({ form, set }: FormFields) {
  return (
    <Field label="活动简介" required hint="参加者能看到，AI 也靠它理解这场活动">
      {(id) => (
        <textarea
          id={id}
          className="ap-textarea"
          rows={4}
          value={form.description}
          maxLength={2000}
          placeholder="这场活动做什么，来了能得到什么"
          onChange={(e) => set("description", e.target.value)}
        />
      )}
    </Field>
  );
}

export function EventTime(fields: FormFields) {
  return (
    <div className="ap-pair">
      <TextField {...fields} name="starts" label="开始时间" required type="datetime-local" />
      <TextField {...fields} name="ends" label="结束时间" required type="datetime-local" />
    </div>
  );
}

export function EnrollmentFields({ form, set, blocked }: FormFields & { blocked: string }) {
  return (
    <div className="ap-pair">
      <Field label="活动类型" hint="决定 AI 访谈问什么">
        {(id) => (
          <select
            id={id}
            className="ap-select"
            value={form.kind}
            onChange={(e) => set("kind", e.target.value as FormState["kind"])}
          >
            {KINDS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="报名方式" hint={blocked || "邀请码印在海报上，需要把关请选审批或仅限名单"}>
        {(id) => (
          <select
            id={id}
            className="ap-select"
            value={form.join_policy}
            onChange={(e) => set("join_policy", e.target.value as FormState["join_policy"])}
          >
            <PolicyOptions blocked={blocked} />
          </select>
        )}
      </Field>
    </div>
  );
}

function HeadCount(fields: FormFields) {
  return (
    <div className="ap-pair">
      <TextField {...fields} name="capacity" label="名额" type="number" min={1} max={5000} />
      <TextField {...fields} name="fee" label="费用" maxLength={30} placeholder="例如：免费" />
    </div>
  );
}

function Highlights({ form, set }: FormFields) {
  return (
    <Rows
      title="活动亮点"
      limit={4}
      rows={form.highlights}
      columns={[
        { key: "title", label: "亮点", max: 20 },
        { key: "text", label: "一句说明", max: 80 },
      ]}
      onChange={(rows) => set("highlights", rows)}
    />
  );
}

function Agenda({ form, set }: FormFields) {
  return (
    <Rows
      title="活动安排"
      limit={12}
      rows={form.agenda}
      columns={[
        { key: "time", label: "时间，如 20 日 09:30", max: 30 },
        { key: "title", label: "做什么", max: 60 },
      ]}
      onChange={(rows) => set("agenda", rows)}
    />
  );
}

function ParticipationNotes({ form, set }: FormFields) {
  return (
    <Field label="参与须知" hint="一行一条，最多 8 条">
      {(id) => (
        <textarea
          id={id}
          className="ap-textarea"
          rows={3}
          value={form.notes}
          onChange={(e) => set("notes", e.target.value)}
        />
      )}
    </Field>
  );
}

export function AdditionalFields(fields: FormFields) {
  return (
    <details className="ap-more">
      <summary>更多内容（选填，不填的栏目主页上不显示）</summary>
      <TextField
        {...fields}
        name="subtitle"
        label="副标题"
        maxLength={60}
        placeholder="一句话说清亮点"
      />
      <TextField
        {...fields}
        name="keywords"
        label="关键词"
        hint="最多 4 个，用空格分开"
        placeholder="智能硬件 现场组队 公开路演"
      />
      <TextField {...fields} name="organizer_name" label="主办方名称" maxLength={40} />
      <HeadCount {...fields} />
      <TextField
        {...fields}
        name="audience"
        label="面向人群"
        hint="不会公开展示，只给 AI 用来做访谈和推荐"
        maxLength={200}
        placeholder="例如：高校学生和独立开发者"
      />
      <Highlights {...fields} />
      <Agenda {...fields} />
      <ParticipationNotes {...fields} />
    </details>
  );
}

type RowFields<K extends string> = {
  title: string;
  limit: number;
  rows: Record<K, string>[];
  columns: { key: K; label: string; max: number }[];
  onChange: (rows: Record<K, string>[]) => void;
};

function Row<K extends string>({
  columns,
  rows,
  title,
  onChange,
  index,
}: RowFields<K> & { index: number }) {
  const row = rows[index];
  return (
    <div className="ap-row">
      {columns.map((column) => (
        <Input
          key={column.key}
          aria-label={`${title}第 ${index + 1} 条：${column.label}`}
          placeholder={column.label}
          maxLength={column.max}
          value={row[column.key]}
          onChange={(e) =>
            onChange(
              rows.map((item, i) =>
                i === index ? { ...item, [column.key]: e.target.value } : item,
              ),
            )
          }
        />
      ))}
      <button
        type="button"
        className="ap-link"
        onClick={() => onChange(rows.filter((_, i) => i !== index))}
      >
        删除
      </button>
    </div>
  );
}

function Rows<K extends string>(props: RowFields<K>) {
  const { title, limit, rows, columns, onChange } = props;
  const empty = () => Object.fromEntries(columns.map((c) => [c.key, ""])) as Record<K, string>;
  return (
    <fieldset className="ap-rows">
      <legend>{title}</legend>
      {rows.map((_, index) => (
        <Row key={index} {...props} index={index} />
      ))}
      {rows.length < limit && (
        <button type="button" className="ap-link" onClick={() => onChange([...rows, empty()])}>
          + 添加一条
        </button>
      )}
    </fieldset>
  );
}

export function EventTitle(fields: FormFields) {
  return (
    <TextField
      {...fields}
      label="活动名称"
      name="title"
      required
      maxLength={40}
      placeholder="例如：智能硬件黑客松"
    />
  );
}
