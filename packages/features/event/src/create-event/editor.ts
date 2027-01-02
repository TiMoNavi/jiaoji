import { useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { draftOwner } from "@jiaoji/web-kit/creation-draft";
import {
  defaultTemplateId,
  missingForPublish,
  type EventEdit,
  type EventSuggestion,
  type EventTemplateId,
  type OwnedEvent,
} from "@jiaoji/schema";
import { checkForm, previewInfo, toEdit, toFormState, type FormState } from "../form-state";
import { rosterProblem, type EnrollmentSource } from "../enrollment-rules";
import { usePosterBackground } from "../poster-background";
import {
  changedFields,
  startDraft,
  submitDraft,
  suggestCopy,
  templateValues,
  updateEvent,
} from "./builder";

export type EventFormProps = EnrollmentSource & {
  onSaved: (event: OwnedEvent) => void;
};

const clean = { text: "", failed: false };

function useFields(event: OwnedEvent | null) {
  const [owner, bind] = useState<string>();
  // 只保留本人改过的字段，避免管理页变更报名方式后被旧值覆盖。
  const [changes, setChanges] = useState<Partial<FormState>>({});
  const [template, setTemplate] = useState<EventTemplateId>(defaultTemplateId);
  const [message, setMessage] = useState(clean);
  const defaults = event ? {} : templateValues(template);
  const form = { ...toFormState(event), ...defaults, ...changes };

  function change(next: Partial<FormState>) {
    setChanges((current) => ({ ...current, ...next }));
    setMessage(clean);
  }
  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    change({ [key]: value });
  }
  function choose(next: EventTemplateId) {
    setTemplate(next);
    setMessage(clean);
  }
  function adopt(draft: EventSuggestion, withTemplate: boolean, account: string) {
    bind(account);
    if (!event && withTemplate) choose(draft.kind);
    change(suggestCopy(draft));
    setMessage({ text: "已填入建议，可以继续修改。", failed: false });
  }
  function clear() {
    setChanges((current) => (current === changes ? {} : current));
  }
  return { owner, form, template, choose, adopt, clear, set, message, setMessage };
}

function enrollment(source: EnrollmentSource, policy: FormState["join_policy"]) {
  const { event } = source;
  const published = event?.status === "published";
  const blocked = rosterProblem(source, published);
  const saveProblem = policy === "roster" ? blocked : "";
  const publishProblem =
    event?.is_owner === false
      ? "发布活动需要创建者本人确认。"
      : policy === "roster"
        ? rosterProblem(source, true)
        : "";
  const admitting =
    published && event.join_policy === "approval" && policy === "open" ? event.pending_count : 0;
  return { published, blocked, saveProblem, publishProblem, admitting };
}

function useDraftWriter(event: OwnedEvent | null, template: EventTemplateId) {
  const draft = useRef<ReturnType<typeof startDraft> | null>(null);
  const [locked, setLocked] = useState(false);
  async function write(edit: EventEdit, owner?: string) {
    if (owner) await draftOwner(AbortSignal.timeout(10000), owner);
    if (event) {
      const changes = changedFields(toEdit(toFormState(event)), edit);
      return Object.keys(changes).length ? updateEvent(event.id, changes, owner) : event;
    }
    if (!draft.current || draft.current.template_id !== template)
      draft.current = startDraft(template);
    const attempt = draft.current;
    try {
      return await submitDraft(attempt, edit, owner);
    } finally {
      setLocked(Boolean(attempt.stored || attempt.uncertain));
    }
  }
  return { write, locked };
}

function checkSave(form: FormState, rules: ReturnType<typeof enrollment>) {
  if (rules.saveProblem) return { edit: null, problem: rules.saveProblem };
  const result = checkForm(form);
  if (result.edit && rules.published) {
    const missing = missingForPublish(previewInfo(form));
    if (missing.length) return { edit: null, problem: `请先补全${missing.join("、")}。` };
  }
  return result;
}

export function useEventEditor(props: EventFormProps) {
  const fields = useFields(props.event);
  const rules = enrollment(props, fields.form.join_policy);
  const { write, locked } = useDraftWriter(props.event, fields.template);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const background = usePosterBackground();
  async function save() {
    if (active.current || background.processing) return;
    const { edit, problem } = checkSave(fields.form, rules);
    if (!edit) return fields.setMessage({ text: problem, failed: true });
    active.current = true;
    setBusy(true);
    fields.setMessage(clean);
    try {
      const stored = await write(edit, fields.owner);
      const saved = await background.save(stored);
      props.onSaved(saved);
      if (props.event) fields.clear();
      fields.setMessage({ text: "已保存", failed: false });
    } catch (error) {
      fields.setMessage({ text: errorText(error), failed: true });
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return { ...fields, ...rules, busy, locked, background, save };
}

export type EventEditor = ReturnType<typeof useEventEditor>;
