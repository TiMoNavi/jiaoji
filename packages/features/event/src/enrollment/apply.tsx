import { useRef, useState } from "react";
import type { RegistrationMine, RegistrationSubmitInput } from "@jiaoji/schema";
import { ApiFailure, errorText } from "@jiaoji/api-client";
import {
  answerList,
  missingRequired,
  requiresConsent,
  type AnswerValue,
  type Values,
} from "./answers";
import { saveDraft, submitAnswers, retryTicket, type Participant } from "./data";
import { Mine, MyHistory, type EnabledMine } from "./read";
import { QuestionFields, AnswerSheet } from "./fields";
import { startFromInvite } from "../invite-route";
import "./enrollment.css";

type Flow = {
  code: string;
  eventId?: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  label: string;
  onContinue: () => Promise<void>;
};
type LoadedProps = Flow & { participant: Participant; mine: RegistrationMine; reload: () => void };

function useAttempt({ code, setBusy, busy }: Flow) {
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const lock = useRef(false);
  async function run(action: () => Promise<void>) {
    if (lock.current || busy) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      if (failure instanceof ApiFailure) {
        if (failure.code === "unauthorized") return startFromInvite(code);
        if (
          failure.registrationRequired ||
          failure.code === "version_conflict" ||
          failure.code === "conflict"
        )
          setStale(true);
      }
      setError(errorText(failure));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { error, stale, run };
}

function useLocalAnswers(mine: EnabledMine) {
  const [values, setValues] = useState<Values>(
    () => new Map(mine.sheet?.answers.map((a) => [a.question_id, a.value])),
  );
  const [consent, setConsent] = useState(false);
  const [saved, setSaved] = useState(mine.sheet?.status === "draft");
  function update(id: string, value: AnswerValue) {
    setSaved(false);
    setConsent(false);
    setValues(new Map(values).set(id, value));
  }
  return { values, saved, setSaved, consent, setConsent, update };
}
function useAnswers(mine: EnabledMine, participant: Participant) {
  const local = useLocalAnswers(mine);
  const { values, saved, setSaved, consent } = local;
  const [submitted, setSubmitted] = useState(mine.sheet?.status === "submitted");
  const previous = useRef<RegistrationSubmitInput>(undefined);
  const answers = answerList(mine.form, values);
  const packet = { version: mine.form.version, answers };
  const needConsent = requiresConsent(answers, mine.prefill);
  async function draft() {
    await saveDraft(participant, packet);
    setSaved(true);
  }
  async function submit() {
    const missing = missingRequired(mine.form, answers);
    if (missing) throw new Error("请先回答「" + missing + "」。");
    if (needConsent && !consent) throw new Error("请核对并确认沿用的名单建议。");
    const ticket = retryTicket(previous.current, packet, needConsent && consent);
    if (previous.current !== ticket && !saved) await draft();
    previous.current = ticket;
    await submitAnswers(participant, ticket);
    setSubmitted(true);
  }
  return { ...local, submitted, answers, needConsent, draft, submit };
}

type SheetProps = LoadedProps & { mine: EnabledMine; run: ReturnType<typeof useAttempt>["run"] };
type SheetState = ReturnType<typeof useAnswers>;

function ConfirmPrefill({ sheet }: { sheet: SheetState }) {
  return (
    <label className="en-choice">
      <input
        type="checkbox"
        required
        checked={sheet.consent}
        onChange={(e) => sheet.setConsent(e.target.checked)}
      />
      我已经核对，确认沿用名单建议
    </label>
  );
}
function SubmitButtons({ props, sheet }: { props: SheetProps; sheet: SheetState }) {
  const { busy, label, run, mine, onContinue } = props;
  return (
    <>
      {sheet.needConsent && <ConfirmPrefill sheet={sheet} />}
      {sheet.saved && <p role="status">已保存草稿，提交前只有你能看到。</p>}
      <div className="en-actions">
        <button
          type="button"
          className="ev-ghost"
          disabled={busy || sheet.saved}
          onClick={() => void run(sheet.draft)}
        >
          存草稿
        </button>
        <button type="submit" className="ev-primary" disabled={busy}>
          {busy ? "处理中…" : "提交答卷并" + label}
        </button>
      </div>
      {mine.complete && (
        <button
          type="button"
          className="en-link"
          disabled={busy}
          onClick={() => void run(onContinue)}
        >
          跳过本版答卷，{label}
        </button>
      )}
    </>
  );
}

function Continue({ busy, label, run, onContinue }: Flow & Pick<SheetProps, "run">) {
  return (
    <button
      type="button"
      className="ev-primary"
      disabled={busy}
      onClick={() => void run(onContinue)}
    >
      {busy ? "处理中…" : label}
    </button>
  );
}

function Sheet(props: SheetProps) {
  const { mine, busy, run, participant, onContinue } = props;
  const sheet = useAnswers(mine, participant);
  if (sheet.submitted)
    return (
      <>
        <p>第 {mine.form.version} 版答卷已提交。</p>
        <AnswerSheet form={mine.form} answers={sheet.answers} />
        <Continue {...props} />
      </>
    );
  async function submit() {
    await sheet.submit();
    await onContinue();
  }
  return (
    <form
      className="en-stack"
      onSubmit={(e) => {
        e.preventDefault();
        void run(submit);
      }}
    >
      <p>报名题 · 第 {mine.form.version} 版</p>
      <p>提交后仅你和本场管理者可查看，答案不会用在画像、推荐或 AI 中。</p>
      <MyHistory participant={participant} mine={mine} />
      <fieldset className="en-fields" disabled={busy}>
        <QuestionFields
          form={mine.form}
          prefill={mine.prefill}
          values={sheet.values}
          onChange={sheet.update}
        />
        <SubmitButtons props={props} sheet={sheet} />
      </fieldset>
    </form>
  );
}

function Loaded(props: LoadedProps) {
  const { mine, reload, busy } = props;
  const { run, error, stale } = useAttempt(props);
  return (
    <div className="en-stack">
      {mine.enabled && mine.form.questions.length ? (
        <Sheet {...props} mine={mine} run={run} />
      ) : (
        <Continue {...props} run={run} />
      )}
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
      {stale && (
        <button type="button" className="en-link" disabled={busy} onClick={reload}>
          重新读取最新报名表
        </button>
      )}
    </div>
  );
}

export function EnrollmentStep(props: Flow) {
  const [attempt, setAttempt] = useState(0);
  return (
    <Mine key={attempt} code={props.code} eventId={props.eventId}>
      {(result) => <Loaded {...props} {...result} reload={() => setAttempt(attempt + 1)} />}
    </Mine>
  );
}
