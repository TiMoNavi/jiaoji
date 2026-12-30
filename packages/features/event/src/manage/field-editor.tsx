import { useState, type FormEvent } from "react";
import { type EventEdit, type OwnedEvent } from "@jiaoji/schema";
import { rosterProblem, AdmissionPreview } from "../enrollment-rules";
import type { Workspace } from "../manage";
import { useCommand } from "./resources";
import { Sheet } from "./ui";
import {
  checkEdit,
  editFields,
  expectedPromotions,
  fieldLabels,
  type EditState,
  type Field,
} from "./field-model";
import { FieldInput } from "./field-input";

type Props = Workspace & { name: Field; returnTo?: string };

function useFieldChange(props: Props) {
  const { event, onChange, roster, name, route, timeline } = props;
  const [initial] = useState(event);
  const [form, update] = useState(() => editFields(initial));
  const command = useCommand();
  function set<K extends keyof EditState>(key: K, value: EditState[K]) {
    command.clear();
    update((previous) => ({ ...previous, [key]: value }));
  }
  const blocked =
    name === "join_policy" ? rosterProblem({ event, roster }, event.status === "published") : "";
  const close = () => route.close(props.returnTo);
  const { edit, issue, changed } = checkEdit(name, form, initial, event);
  const disabled =
    !changed || !!issue || command.busy || (edit.join_policy === "roster" && !!blocked);
  function submit(e: FormEvent) {
    e.preventDefault();
    if (disabled) return;
    void command.run<OwnedEvent>("/events/" + event.id, "PATCH", edit, (saved) => {
      onChange(saved);
      if (name === "time") void timeline.refresh();
      close();
    });
  }
  return {
    form,
    set,
    blocked,
    edit,
    disabled,
    submit,
    close,
    issue: issue || command.issue,
    busy: command.busy,
  };
}

function Confirmation({ name, event, edit, stage }: Props & { edit: EventEdit }) {
  if (event.status !== "published") return null;
  if (name === "time" || name === "location") {
    const timing =
      name === "time" &&
      (!!event.info.untimed !== !!edit.untimed ||
        !!event.info.time_pending !== !!edit.time_pending);
    return (
      <>
        <p className="org-note">
          保存后将通知 {event.member_count} 位已报名的人。仅发站内通知，不发短信或微信。
        </p>
        {timing && (
          <label className="org-check">
            <input type="checkbox" required />
            我确认更改时间安排，当前和后续步骤的时间可能受影响。
          </label>
        )}
      </>
    );
  }
  if (edit.join_policy === "open" && event.pending_count > 0)
    return (
      <label className="org-check" key={event.pending_count}>
        <input type="checkbox" required />
        我确认改为谁都能来。现有 {event.pending_count}{" "}
        份申请中，符合条件的人将按名额自动处理，结果仅通过站内通知送达。
      </label>
    );
  const count = stage === "未开始" ? expectedPromotions(event, edit, Date.now()) : 0;
  return count > 0 ? (
    <p className="org-note">预计最多递补 {count} 人。只给递补成功的人发站内通知。</p>
  ) : null;
}

export function FieldEditor(props: Props) {
  const { name, event, roster } = props;
  const state = useFieldChange(props);
  const { busy, issue, submit, disabled, close } = state;
  const notify = event.status === "published" && (name === "time" || name === "location");
  return (
    <Sheet title={"修改" + fieldLabels[name]} close={close} busy={busy}>
      <form className="org-stack org-inputs" onSubmit={submit}>
        <fieldset className="console-inputs org-stack" disabled={busy}>
          <FieldInput {...state} name={name} />
          {name === "join_policy" && roster.overview && (
            <AdmissionPreview
              policy={state.form.join_policy}
              admits={roster.overview.admits !== false}
            />
          )}
          <Confirmation {...props} edit={state.edit} />
        </fieldset>
        {issue && (
          <p role="alert" className="ev-error">
            {issue}
          </p>
        )}
        <button type="submit" className="host-primary" disabled={disabled}>
          {busy ? "正在保存…" : notify ? "保存并通知 " + event.member_count + " 人" : "保存"}
        </button>
      </form>
    </Sheet>
  );
}
