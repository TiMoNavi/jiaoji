"use client";

import { useEffect, useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import {
  draftsFor,
  type CreationDraftField,
  type CreationHost,
  type DraftDescription,
} from "@jiaoji/schema";
import { requestDraft, type LegacyRequest, type DraftScope, type DraftValues } from "./request";
import { DraftReview, type DraftActions } from "./review";
import "./style.css";

export type { DraftValues } from "./request";
export { draftOwner } from "./request";

type Props = DraftActions & {
  host: CreationHost;
  scope?: DraftScope;
  placeholder: string;
  legacy?: LegacyRequest;
  copyOnly?: boolean;
  expectedOwner?: string;
  hint?: string;
};
type InputState = { idea: string; own: boolean; selected: Record<string, string> };
const initial: InputState = { idea: "", own: false, selected: {} };
type Receipt = { fields: CreationDraftField[]; owner: string; before: DraftValues };

function draftInput(spec: DraftDescription, data: InputState, scope?: DraftScope) {
  return {
    id: spec.id,
    idea: data.idea.trim(),
    use_own_profile: data.own,
    event_id: scope?.eventId,
    activity_id: scope?.activityId,
    activity_version: scope?.version,
    choices: Object.entries(data.selected)
      .filter(([, v]) => !!v)
      .map(([key, value]) => ({ key, value })),
  };
}

function candidateFields(fields: CreationDraftField[], spec: DraftDescription, copyOnly?: boolean) {
  if (!copyOnly) return fields;
  return fields.filter((field) =>
    spec.fields.some((item) => item.key === field.key && item.policy === "suggest"),
  );
}

function useProposal(props: Props, spec: DraftDescription) {
  const active = useRef<AbortController | null>(null);
  const [data, set] = useState(initial);
  const [receipt, show] = useState<Receipt>();
  const [error, report] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => () => active.current?.abort(), []);
  const ready = !props.busy && !busy && data.idea.trim().length >= 2;
  function change(patch: Partial<InputState>) {
    set((old) => ({ ...old, ...patch }));
    show(undefined);
    report("");
  }
  async function run() {
    if (!ready || active.current) return;
    const control = new AbortController();
    active.current = control;
    wait(true);
    show(undefined);
    report("");
    try {
      const input = {
        ...draftInput(spec, data, props.scope),
        expected_user_id: props.expectedOwner,
      };
      const { fields: result, owner } = await requestDraft(spec, input, control, props.legacy);
      const shown = candidateFields(result, spec, props.copyOnly);
      if (!control.signal.aborted) show({ fields: shown, owner, before: props.current ?? {} });
    } catch (failure) {
      if (!control.signal.aborted) report(errorText(failure));
    } finally {
      active.current = null;
      if (!control.signal.aborted) wait(false);
    }
  }
  return { data, change, busy, receipt, ready, error, run, dismiss: () => show(undefined) };
}

type Panel = { spec: DraftDescription; props: Props };
function ProfileConsent({ controller }: { controller: ReturnType<typeof useProposal> }) {
  return (
    <label className="creation-consent">
      <input
        type="checkbox"
        checked={controller.data.own}
        onChange={(event) => controller.change({ own: event.target.checked })}
      />
      这次允许 AI 参考我已发布的公开介绍
    </label>
  );
}

function Options({
  spec,
  controller,
}: {
  spec: DraftDescription;
  controller: ReturnType<typeof useProposal>;
}) {
  const { data, change } = controller;
  function pick(key: string, value: string) {
    change({ selected: { ...data.selected, [key]: data.selected[key] === value ? "" : value } });
  }
  return (
    <>
      {spec.questions.map(({ key, options, label }) => (
        <div key={key} className="creation-options" role="group" aria-label={label}>
          <span>{label}（可选）</span>
          {options.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={data.selected[key] === value}
              onClick={() => pick(key, value)}
            >
              {value}
            </button>
          ))}
          {data.selected[key] && <small>你选的</small>}
        </div>
      ))}
      {spec.sources.includes("own_publication") && <ProfileConsent controller={controller} />}
    </>
  );
}

function Proposal({ spec, props }: Panel) {
  const controller = useProposal(props, spec);
  const { data, ready, busy, run, error, receipt, change, dismiss } = controller;
  return (
    <>
      <fieldset disabled={busy || props.busy}>
        <label className="creation-row">
          <strong>说一句话，让 AI 起草</strong>
          <textarea
            rows={2}
            maxLength={500}
            placeholder={props.placeholder}
            value={data.idea}
            onChange={(e) => change({ idea: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void run();
              }
            }}
          />
        </label>
        <Options spec={spec} controller={controller} />
        <div className="creation-options">
          <button type="button" className="creation-confirm" disabled={!ready} onClick={run}>
            {busy ? "起草中…" : error || receipt ? "重新起草" : "起草"}
          </button>
          <span className="creation-hint">{props.hint ?? "也可以直接在下方填写。"}</span>
        </div>
      </fieldset>
      {error && (
        <p role="alert">
          {error}
          {spec.host !== "automation" && " 可以直接在下方填表。"}
        </p>
      )}
      {receipt && <DraftReview {...props} {...receipt} spec={spec} dismiss={dismiss} />}
    </>
  );
}

/** 宿主只负责把本人核对过的字段填进原表，选择其他说明不会执行任何写操作。 */
export function CreationPanel(props: Props) {
  const specs = draftsFor(props.host).filter(
    (d) => !props.scope?.draftId || d.id === props.scope.draftId,
  );
  const [id, select] = useState("");
  const spec = specs.find((d) => d.id === id) ?? specs.find((d) => d.id === props.host) ?? specs[0];
  if (!spec) return null;
  const key = [spec.id, props.scope?.eventId, props.scope?.activityId, props.scope?.version].join(
    "/",
  );
  return (
    <div className="creation-panel">
      {specs.length > 1 && (
        <label className="creation-row">
          起草类型
          <select value={spec.id} disabled={props.busy} onChange={(e) => select(e.target.value)}>
            {specs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
        </label>
      )}
      <Proposal key={key} props={props} spec={spec} />
    </div>
  );
}
