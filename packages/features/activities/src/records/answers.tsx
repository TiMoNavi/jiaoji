"use client";
import { useState, type FormEvent } from "react";
import type { FieldAnswers, RecordField } from "@jiaoji/schema";
import { rules, type RecordActivity } from "./view";

type FormProps = {
  activity: RecordActivity;
  busy: boolean;
  submit: (values: FieldAnswers) => Promise<boolean>;
};

export function choicesFor(field: RecordField) {
  const choices = field.choices ?? [];
  return field.type === "single" && !field.required ? [...choices, ""] : choices;
}

function Question({ field, index }: { field: RecordField; index: number }) {
  const { type, id, required } = field;
  const heading = (
    <span>
      {index + 1}. {field.label} <small>{required ? "必填" : "选填"}</small>
    </span>
  );
  if (type === "single" || type === "multiple")
    return (
      <fieldset className="record-choices">
        <legend>
          {heading} · {type === "multiple" ? "可多选" : "单选"}
        </legend>
        {choicesFor(field).map((option) => (
          <label key={option}>
            <input
              name={id}
              type={type === "multiple" ? "checkbox" : "radio"}
              value={option}
              required={type === "single" && required}
            />
            <span>{option || "暂不选择"}</span>
          </label>
        ))}
      </fieldset>
    );
  return (
    <label className="ac-field">
      {heading}
      {type === "long" ? (
        <textarea name={id} required={required} rows={4} maxLength={500} />
      ) : (
        <input name={id} required={required} type="text" maxLength={120} />
      )}
    </label>
  );
}

export function readForm(fields: RecordField[], data: FormData): FieldAnswers {
  const values: FieldAnswers = {};
  for (const field of fields) {
    const answers = data
      .getAll(field.id)
      .map((value) => String(value).trim())
      .filter(Boolean);
    if (!answers.length) {
      if (field.required) throw new Error("请填写「" + field.label + "」");
      continue;
    }
    values[field.id] = field.type === "multiple" ? answers : answers[0]!;
  }
  if (!Object.keys(values).length) throw new Error("请至少填写一项内容");
  return values;
}

export function Answers({ fields, values }: { fields: RecordField[]; values: FieldAnswers }) {
  return (
    <dl className="record-values">
      {fields.map(({ id, label }) => {
        const value = values[id];
        return value ? (
          <div key={id}>
            <dt>{label}</dt>
            <dd>{Array.isArray(value) ? value.join("、") : value}</dd>
          </div>
        ) : null;
      })}
    </dl>
  );
}

function useEntryForm({ activity, submit }: FormProps) {
  const [review, setReview] = useState<FieldAnswers>();
  const [error, setError] = useState("");
  const fields = activity.data.content?.questions ?? [];
  const label = rules(activity).submitLabel ?? "提交";
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (review) {
      if (await submit(review)) {
        HTMLFormElement.prototype.reset.call(form);
        setReview(undefined);
      }
      return;
    }
    setError("");
    try {
      setReview(readForm(fields, new FormData(form)));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "请检查填写的内容");
    }
  }
  return { review, edit: () => setReview(undefined), error, fields, label, send };
}

export function EntryForm(props: FormProps) {
  const { busy } = props;
  const { review, edit, error, fields, label, send } = useEntryForm(props);
  return (
    <form className="ac-stack" onSubmit={(event) => void send(event)}>
      <fieldset hidden={!!review} disabled={!!review || busy} className="record-inputs">
        {fields.map((field, index) => (
          <Question key={field.id} field={field} index={index} />
        ))}
      </fieldset>
      {review && (
        <div className="ac-card" role="group" aria-label="核对内容">
          <h3>请确认填写的内容</h3>
          <Answers fields={fields} values={review} />
        </div>
      )}
      {error && (
        <p role="alert" className="ac-error">
          {error}
        </p>
      )}
      <ReviewButtons label={label} busy={busy} reviewing={!!review} edit={edit} />
    </form>
  );
}

function ReviewButtons({
  label,
  busy,
  reviewing,
  edit,
}: {
  label: string;
  busy: boolean;
  reviewing: boolean;
  edit: () => void;
}) {
  return (
    <div className="ac-actions">
      <button type="submit" className="ac-primary" disabled={busy}>
        {reviewing ? label : "下一步，核对内容"}
      </button>
      {reviewing && (
        <button type="button" className="ac-link" disabled={busy} onClick={edit}>
          返回修改
        </button>
      )}
    </div>
  );
}
