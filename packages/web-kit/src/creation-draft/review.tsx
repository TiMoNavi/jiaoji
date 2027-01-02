import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import type { DraftFieldSpec, CreationDraftField, DraftDescription } from "@jiaoji/schema";
import { draftOwner, unchangedFields, type DraftValues } from "./request";

export type DraftActions = {
  reviewClass?: string;
  apply: (values: DraftValues, withTemplate: boolean, owner: string) => void;
  current?: DraftValues;
  template?: (values: DraftValues) => string | undefined;
  choices?: Readonly<Record<string, string>>;
  accept?: string;
  busy?: boolean;
};

type Props = DraftActions & {
  owner: string;
  before: DraftValues;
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

function useAcceptance(props: Props, values: DraftValues) {
  const current = useRef({ props, values });
  useLayoutEffect(() => {
    current.current = { props, values };
  });
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const [checking, wait] = useState(false);
  const [error, report] = useState("");
  async function accept(extra = false) {
    if (active.current || props.busy) return;
    const stop = new AbortController();
    active.current = stop;
    wait(true);
    try {
      const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(10000)]);
      await draftOwner(signal, props.owner);
      const latest = current.current;
      if (latest.props.busy || !Object.keys(latest.values).length) return;
      latest.props.apply(
        latest.values,
        extra && !!latest.props.template?.(latest.values),
        props.owner,
      );
      latest.props.dismiss();
    } catch (failure) {
      if (!stop.signal.aborted) report(errorText(failure));
    } finally {
      active.current = null;
      if (!stop.signal.aborted) wait(false);
    }
  }
  return { accept, error, checking };
}

function ReviewActions({ props, values }: { props: Props; values: DraftValues }) {
  const { busy, dismiss } = props;
  const ready = unchangedFields(values, props.before, props.current ?? {});
  const { accept, error, checking } = useAcceptance(props, ready);
  const next = props.template?.(ready);
  const disabled = busy || checking || !Object.keys(ready).length;
  return (
    <div className="creation-options">
      {Object.keys(ready).length < Object.keys(values).length && (
        <span role="status">起草后手填的内容会保留。</span>
      )}
      {error && <p role="alert">{error} 请重新核对。</p>}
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
  const privateNote = spec.host === "automation";
  const [changes, set] = useState<DraftValues>({});
  const values = Object.fromEntries(
    fields
      .map((field) => [field.key, (changes[field.key] ?? field.value).trim()])
      .filter(([, value]) => !!value),
  );
  return (
    <div className={["creation-review", props.reviewClass].filter(Boolean).join(" ")}>
      <strong>
        {privateNote
          ? "核对活动总结"
          : values[spec.fields.find((f) => f.required)?.key ?? ""] || "核对建议"}
      </strong>
      <span className="creation-hint">
        {privateNote
          ? "草稿只在本页显示，不会保存或发布。"
          : "清空可跳过这一项。只填入下方表单，确认保存后才生效。"}
      </span>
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
      <span className="creation-hint">
        {!privateNote && "保存后可"}
        {spec.next}。
      </span>
    </div>
  );
}
