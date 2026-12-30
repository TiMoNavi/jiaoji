import { useEffect, useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import type { EntryView } from "@jiaoji/schema";
import { draftOwner } from "@jiaoji/web-kit/creation-draft";
import type { Action } from "../../teams/actions";

type Props = {
  entry: EntryView;
  eventId: string;
  activityId: string;
  act: Action;
  busy: boolean;
  canChange: boolean;
};

export function ownContribution(entry: EntryView, id: string) {
  if (!entry.members.some((p) => p.user_id === id)) return null;
  return entry.contributions?.find((p) => p.user_id === id)?.description ?? "";
}

export function contributionInput(entry: EntryView, id: string, value: string) {
  const description = value.trim();
  if (ownContribution(entry, id) === null || description.length > 120) return;
  return { entry_id: entry.id, expected_user_id: id, description };
}

type EditorProps = { props: Props; owner: string; close: () => void };
function useCredit({ props, owner, close }: EditorProps) {
  const { entry, busy, canChange, act } = props;
  const [error, report] = useState("");
  const [checking, wait] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const current = ownContribution(entry, owner);
  const [value, set] = useState(current ?? "");
  async function save(text: string) {
    const input = contributionInput(entry, owner, text);
    if (!input || (input.description && !canChange) || pending.current || busy) return;
    const message = input.description ? "已确认自己的分工" : "已撤回自己的分工";
    const controller = new AbortController();
    pending.current = controller;
    wait(true);
    report("");
    try {
      await draftOwner(AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]), owner);
      if (await act("contribution", input, message)) close();
    } catch (failure) {
      if (!controller.signal.aborted) report(errorText(failure));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) wait(false);
    }
  }
  return { current, value, set, save, busy: busy || checking, canChange, error };
}

function EditField({
  busy,
  value,
  set,
}: Pick<ReturnType<typeof useCredit>, "busy" | "value" | "set">) {
  return (
    <label className="ac-field">
      我做的部分
      <textarea
        rows={2}
        maxLength={120}
        value={value}
        disabled={busy}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}

function Editor(args: EditorProps) {
  const { current, value, set, save, busy, canChange, error } = useCredit(args);
  const { close } = args;
  if (current === null)
    return <p className="ac-muted">重新提交作品并核对本次署名后，才能确认分工。</p>;
  if (!canChange && !current) return <p className="ac-muted">本次没有可撤回的分工。</p>;
  return (
    <section className="ac-copy">
      {canChange && <EditField value={value} busy={busy} set={set} />}
      <p className="ac-muted">分工会显示在作品里。海报署名需另行同意。</p>
      {error && (
        <p role="alert" className="ac-error">
          {error}
        </p>
      )}
      <div className="ac-actions">
        {canChange && (
          <button
            type="button"
            className="ac-primary"
            disabled={busy || !value.trim()}
            onClick={() => void save(value)}
          >
            确认我的分工
          </button>
        )}
        {current && (
          <button type="button" className="ac-link" disabled={busy} onClick={() => void save("")}>
            撤回我的分工
          </button>
        )}
        <button type="button" className="ac-link" disabled={busy} onClick={close}>
          取消
        </button>
      </div>
    </section>
  );
}

function useOwner() {
  const active = useRef<AbortController | null>(null);
  const [owner, setOwner] = useState("");
  const [error, report] = useState("");
  const [reading, wait] = useState(false);
  useEffect(() => () => active.current?.abort(), []);
  async function check() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    wait(true);
    report("");
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
      const id = await draftOwner(signal);
      if (!controller.signal.aborted) setOwner(id);
    } catch (reason) {
      if (!controller.signal.aborted) report(errorText(reason));
    } finally {
      active.current = null;
      if (!controller.signal.aborted) wait(false);
    }
  }
  return { owner, error, reading, check, close: () => setOwner("") };
}

function MyContribution(props: Props) {
  const { owner, error, reading, check, close } = useOwner();
  if (owner) return <Editor props={props} owner={owner} close={close} />;
  return (
    <>
      <button
        type="button"
        className="ac-link"
        disabled={props.busy || reading}
        onClick={() => void check()}
      >
        {reading ? "核对账号中…" : props.canChange ? "填写我的分工" : "核对我的分工"}
      </button>
      {error && (
        <p className="ac-error" role="alert">
          {error} 请重新核对。
        </p>
      )}
    </>
  );
}

export function Contributions(props: Props) {
  const { entry, activityId, eventId } = props;
  const contributions = entry.contributions?.flatMap(({ user_id, description }) => {
    const person = entry.members.find((item) => item.user_id === user_id);
    return person ? [{ ...person, description }] : [];
  });
  if (!contributions?.length && !props.canChange) return null;
  return (
    <section className="ac-copy">
      <h4>谁做了什么</h4>
      {contributions?.map((person) => (
        <p key={person.user_id}>
          {person.display_name} · {person.description}
        </p>
      ))}
      <MyContribution
        key={[eventId, activityId, entry.id, entry.updated_at].join("/")}
        {...props}
      />
    </section>
  );
}
