import { useState, type FormEvent } from "react";
import { type EventEdit, type OwnedEvent } from "@jiaoji/schema";
import { rosterProblem, AdmissionPreview } from "../enrollment-rules";
import type { Workspace } from "../manage";
import { useCommand } from "./resources";
import { Sheet } from "./ui";
import {
  checkEdit,
  editFields,
  fieldNotice,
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
    notice: changed && !issue ? fieldNotice(name, event, edit, Date.now()) : undefined,
    submit,
    close,
    issue: issue || command.issue,
    busy: command.busy,
  };
}

function Confirmation({ name, event, edit }: { name: Field; event: OwnedEvent; edit: EventEdit }) {
  if (event.status !== "published") return null;
  const timing =
    name === "time" &&
    (!!event.info.untimed !== !!edit.untimed || !!event.info.time_pending !== !!edit.time_pending);
  if (timing)
    return (
      <label className="org-check">
        <input type="checkbox" required />
        我确认更改时间安排，当前和后续步骤的时间可能受影响。
      </label>
    );
  if (edit.join_policy === "open" && event.join_policy !== "open" && event.pending_count > 0)
    return (
      <label className="org-check" key={event.pending_count}>
        <input type="checkbox" required />
        我确认改为谁都能来，并自动处理现有的 {event.pending_count} 份申请。
      </label>
    );
  return null;
}

export function FieldEditor(props: Props) {
  const { name, event, roster } = props;
  const state = useFieldChange(props);
  const { busy, issue, submit, disabled, close, notice } = state;
  return (
    <Sheet title={"修改" + fieldLabels[name]} close={close} busy={busy}>
      <form className="org-stack org-inputs" onSubmit={submit}>
        <fieldset className="console-inputs org-stack" disabled={busy}>
          <FieldInput {...state} name={name} event={event} />
          {name === "join_policy" && roster.overview && (
            <AdmissionPreview
              policy={state.form.join_policy}
              admits={roster.overview.admits !== false}
            />
          )}
          {notice && (
            <p className="org-note" aria-live="polite">
              {notice.note}
            </p>
          )}
          <Confirmation name={name} event={event} edit={state.edit} />
        </fieldset>
        {issue && (
          <p role="alert" className="ev-error">
            {issue}
          </p>
        )}
        <button type="submit" className="host-primary" disabled={disabled}>
          {busy ? "正在保存…" : (notice?.button ?? "保存")}
        </button>
      </form>
    </Sheet>
  );
}
