import { useState } from "react";
import type { DraftFieldSpec, CreationDraftField, DraftDescription } from "@jiaoji/schema";
import type { DraftValues } from "./request";

export type DraftActions = {
  reviewClass?: string;
  apply: (values: DraftValues, withTemplate: boolean) => void;
  template?: (values: DraftValues) => string | undefined;
  choices?: Readonly<Record<string, string>>;
  accept?: string;
  busy?: boolean;
};

type Props = DraftActions & {
  spec: DraftDescription;
  fields: CreationDraftField[];
  dismiss: () => void;
};
const origins = { ai: "AI 起草", said: "你说的", selected: "你选的" };
type RowProps = {
  field: CreationDraftField;
  spec: DraftFieldSpec;
  value: string;
  update: (text: string) => void;
  choices?: Readonly<Record<string, string>>;
};

function ReviewRow({ field, spec, value, update, choices }: RowProps) {
  const origin = value === field.value ? origins[field.origin] : "你改的";
  const labelled = spec.control === "choice" && choices;
  return (
    <label className="creation-row">
      <span>
        {spec.label}
        <small data-edited={value !== field.value}>{origin}</small>
      </span>
      {labelled ? (
        <select value={value} onChange={(e) => update(e.target.value)}>
          {Object.entries(choices).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      ) : (
        <textarea
          value={value}
          rows={spec.control === "text" ? 3 : 1}
          maxLength={spec.length}
          onChange={(e) => update(e.target.value)}
        />
      )}
      {spec.hint && <span className="creation-hint">{spec.hint}</span>}
    </label>
  );
}

function ReviewActions({ props, values }: { props: Props; values: DraftValues }) {
  const { busy, dismiss } = props;
  const next = props.template?.(values);
  const disabled = busy || !Object.keys(values).length;
  function accept(extra = false) {
    props.apply(values, extra);
    dismiss();
  }
  return (
    <div className="creation-options">
      {next && (
        <button type="button" disabled={disabled} onClick={() => accept(true)}>
          {next}
        </button>
      )}
      <button
        type="button"
        className="creation-confirm"
        disabled={disabled}
        onClick={() => accept()}
      >
        {props.accept ?? "填入表单"}
      </button>
      <button type="button" disabled={busy} onClick={dismiss}>
        保留原稿
      </button>
    </div>
  );
}

export function DraftReview(props: Props) {
  const { spec, fields, choices } = props;
  const [changes, set] = useState<DraftValues>({});
  const values = Object.fromEntries(
    fields
      .map((field) => [field.key, (changes[field.key] ?? field.value).trim()])
      .filter(([, value]) => !!value),
  );
  return (
    <div className={["creation-review", props.reviewClass].filter(Boolean).join(" ")}>
      <strong>{values[spec.fields.find((f) => f.required)?.key ?? ""] || "核对建议"}</strong>
      <span className="creation-hint">清空可跳过这一项。只填入下方表单，确认保存后才生效。</span>
      {fields.map((field) => (
        <ReviewRow
          key={field.key}
          field={field}
          spec={spec.fields.find((f) => f.key === field.key)!}
          value={changes[field.key] ?? field.value}
          choices={choices}
          update={(value) => set((prev) => ({ ...prev, [field.key]: value }))}
        />
      ))}
      <ReviewActions props={props} values={values} />
      <span className="creation-hint">保存后可{spec.next}。</span>
    </div>
  );
}
