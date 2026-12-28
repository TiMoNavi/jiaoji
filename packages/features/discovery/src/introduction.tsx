import { useEffect, useRef, useState } from "react";
import { requestProblem, resendLimitReached } from "./swipe/requests";
import { ExchangeConfirmation } from "./swipe/exchange";
import { ApiFailure } from "@jiaoji/api-client";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";
import {
  IntroductionCheckFailed,
  prepareMessage,
  submitIntroduction,
  type Attempt,
  type Receipt,
  type Source,
} from "./person-access";

type State =
  | { status: "editing" | "confirm" | "sending" }
  | {
      status: "invalid" | "retry" | "conflict" | "expired" | "recheck" | "limited";
      message: string;
    }
  | { status: "sent"; receipt: Receipt };
type Form = ReturnType<typeof useIntroduction>;

function failure(error: unknown): State {
  if (resendLimitReached(error)) return { status: "limited", message: requestProblem(error) };
  if (error instanceof IntroductionCheckFailed)
    return { status: "recheck", message: error.message };
  const code = error instanceof ApiFailure ? error.code : "network";
  if (code === "conflict") return { status: "conflict", message: "已有申请，请先到收件箱核对。" };
  if (code === "validation_failed" || code === "bad_request")
    return { status: "invalid", message: "请修改介绍语后再试。" };
  if (["unauthorized", "forbidden", "not_found", "gone"].includes(code))
    return { status: "expired", message: "这条推荐已失效，请回到本场重新查看。" };
  return { status: "retry", message: "还不能确认是否发出。请先核对收件箱，再决定是否重试。" };
}

type IntroductionSource = Source & { onUnavailable?: (error: unknown) => void };

function useDelivery(source: IntroductionSource, setState: (state: State) => void) {
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  return async (attempt: Attempt) => {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setState({ status: "sending" });
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
      const receipt = await submitIntroduction(source, attempt, signal);
      if (!controller.signal.aborted) setState({ status: "sent", receipt });
    } catch (error) {
      if (controller.signal.aborted) return;
      const result = failure(error);
      if (result.status === "recheck" || result.status === "expired") source.onUnavailable?.(error);
      setState(result);
    } finally {
      current.current = null;
    }
  };
}

export function useIntroduction(source: IntroductionSource, draft = "") {
  const [note, setNote] = useState(() => hideContacts(draft));
  const [state, setState] = useState<State>({ status: "editing" });
  const attempt = useRef<Attempt | undefined>(undefined);
  const deliver = useDelivery(source, setState);
  const edit = (text: string) => {
    setState({ status: "editing" });
    setNote(text);
  };
  const submit = () => {
    if (state.status === "confirm" && attempt.current) return deliver(attempt.current);
    if (!["editing", "invalid", "retry"].includes(state.status)) return;
    try {
      attempt.current = prepareMessage(note, attempt.current);
      setState({ status: "confirm" });
    } catch {
      setState({ status: "invalid", message: "请写下想聊的事，先别留下联系方式。" });
    }
  };
  return { note, state, edit, submit, source };
}

function Incoming({ source, id }: { source: Source; id: string }) {
  const [result, finish] = useState<"later" | "accepted">();
  if (result) {
    const accepted = result === "accepted";
    const tab = accepted ? "contacts" : "incoming";
    return (
      <p role="status">
        {accepted ? "你们已经是联系人。" : "先放着，TA 不会收到提醒。"}{" "}
        <a href={"/inbox?tab=" + tab + "&grant_id=" + id}>查看收件箱</a>
      </p>
    );
  }
  return (
    <ExchangeConfirmation
      source={source}
      id={id}
      onAccepted={() => finish("accepted")}
      onCancel={() => finish("later")}
    />
  );
}

function Explanation({ form, name }: { form: Form; name: string }) {
  const { state, source } = form;
  if (state.status === "sent" && state.receipt.status === "incoming")
    return <Incoming source={source} id={state.receipt.id} />;
  if (state.status === "sent")
    return (
      <p role="status">
        {state.receipt.text} <a href={state.receipt.href}>查看收件箱</a>
      </p>
    );
  if (state.status === "confirm")
    return (
      <p role="status" className="pp-confirm-note">
        确认后会把这段留言发给 {name}。
      </p>
    );
  if ("message" in state)
    return (
      <p role="alert" className="pp-error">
        {state.message}{" "}
        {!["invalid", "limited"].includes(state.status) && <a href="/inbox">核对收件箱</a>}
      </p>
    );
  return <p className="pp-small">先说说你想聊什么。双方同意后，才能看到彼此授权的联系方式。</p>;
}

export function IntroductionNote({ form, name }: { form: Form; name: string }) {
  const { note, edit, state } = form;
  return (
    <>
      <label className="pp-note-label">
        介绍语 <span>{note.length} / 500</span>
        <textarea
          className="pp-draft"
          rows={3}
          maxLength={500}
          placeholder={`跟${name}打个招呼吧`}
          value={note}
          disabled={state.status !== "editing" && state.status !== "invalid"}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <Explanation name={name} form={form} />
    </>
  );
}

export function SubmitIntroduction({ form }: { form: Form }) {
  const { state, note, submit } = form;
  if (["sent", "conflict", "expired", "recheck", "limited"].includes(state.status)) return null;
  const text =
    state.status === "sending"
      ? "正在发送…"
      : state.status === "confirm"
        ? "确认发送"
        : state.status === "retry"
          ? "核对后重试"
          : "检查留言并继续";
  return (
    <button
      type="button"
      className="pp-btn pp-btn-primary"
      disabled={state.status === "sending" || !note.trim()}
      onClick={submit}
    >
      {text}
    </button>
  );
}
