import { useRef, useState, type ReactNode } from "react";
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
import { Mine, MyAnswers, MyHistory, type EnabledMine } from "./read";
import { QuestionFields, AnswerSheet } from "./fields";
import { startFromInvite } from "../invite-route";
import "./enrollment.css";

type Actions = {
  busy: boolean;
  setBusy: (busy: boolean) => void;
};
type Flow = Actions & {
  code: string;
  eventId?: string;
  label: string;
  onContinue: () => Promise<void>;
};
type LoadedProps = Actions & {
  flow?: Flow;
  participant: Participant;
  mine: RegistrationMine;
  reload: () => void;
};

function useAttempt({ participant: { code }, setBusy, busy }: LoadedProps) {
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [denied, setDenied] = useState(false);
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
        if (failure.code === "unauthorized" && code) return startFromInvite(code);
        if (["unauthorized", "forbidden", "not_found", "gone"].includes(failure.code))
          setDenied(true);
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
  return { error, stale, denied, run };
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
  const [submitted, setSubmitted] = useState(false);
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
    const ticket = retryTicket(
      previous.current,
      packet,
      needConsent && consent,
      mine.correction_of,
    );
    if (!mine.correction_of && previous.current !== ticket && !saved) await draft();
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
  const { busy, flow, run, mine, reload } = props;
  const label = mine.correction_of
    ? "提交补正并重新申请"
    : flow
      ? "提交答卷并" + flow.label
      : "提交答卷";
  return (
    <>
      {sheet.needConsent && <ConfirmPrefill sheet={sheet} />}
      {sheet.saved && <p role="status">已保存草稿，提交前只有你能看到。</p>}
      <div className="en-actions">
        <button
          type="button"
          className="ev-ghost"
          disabled={busy || sheet.saved}
          onClick={mine.correction_of ? reload : () => void run(sheet.draft)}
        >
          {mine.correction_of ? "取消修改" : "存草稿"}
        </button>
        <button type="submit" className="ev-primary" disabled={busy}>
          {busy ? "处理中…" : label}
        </button>
      </div>
      {mine.complete && flow && !mine.correction_of && (
        <button
          type="button"
          className="en-link"
          disabled={busy}
          onClick={() => void run(flow.onContinue)}
        >
          跳过本版答卷，{flow.label}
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

type ReceiptProps = {
  mine: EnabledMine;
  answers: RegistrationSubmitInput["answers"];
  children: ReactNode;
};

function Receipt({ mine, answers, children }: ReceiptProps) {
  return (
    <>
      <p>第 {mine.form.version} 版答卷已提交。</p>
      <AnswerSheet form={mine.form} answers={answers} />
      {children}
    </>
  );
}

function Sheet(props: SheetProps) {
  const { mine, busy, run, participant, flow, reload } = props;
  const sheet = useAnswers(mine, participant);
  if (sheet.submitted)
    return (
      <Receipt mine={mine} answers={sheet.answers}>
        {flow && <Continue {...flow} run={run} />}
      </Receipt>
    );
  async function submit() {
    await sheet.submit();
    if (flow) await flow.onContinue();
    else reload();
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
      {mine.correction_of && <p>提交补正后会替换本版原答卷。取消修改会保留原答卷。</p>}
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

function Answers(props: LoadedProps & Pick<SheetProps, "run">) {
  const { mine, participant, flow, busy, run } = props;
  const [editing, setEditing] = useState(false);
  if (!flow && !editing)
    return (
      <MyAnswers
        participant={participant}
        mine={mine}
        busy={busy}
        onFill={() => setEditing(true)}
      />
    );
  if (!mine.enabled || !mine.form.questions.length) return flow && <Continue {...flow} run={run} />;
  if (!editing && flow && mine.sheet?.status === "submitted")
    return (
      <Receipt mine={mine} answers={mine.sheet.answers}>
        {mine.correction_of && (
          <>
            <p>你可以修改答卷后重新申请，也可以用原答卷报名。</p>
            <button
              className="ev-ghost"
              type="button"
              disabled={busy}
              onClick={() => setEditing(true)}
            >
              修改答卷
            </button>
          </>
        )}
        <Continue {...flow} run={run} />
      </Receipt>
    );
  return <Sheet {...props} mine={mine} />;
}

function Loaded(props: LoadedProps) {
  const { reload, busy } = props;
  const { run, error, stale, denied } = useAttempt(props);
  return (
    <div className="en-stack">
      {!denied && <Answers {...props} run={run} />}
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
      {(stale || denied) && (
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
      {(result) => (
        <Loaded {...props} {...result} flow={props} reload={() => setAttempt(attempt + 1)} />
      )}
    </Mine>
  );
}

export function RegistrationRecord({ eventId, ...actions }: Actions & { eventId: string }) {
  const [attempt, setAttempt] = useState(0);
  return (
    <Mine key={attempt} eventId={eventId}>
      {(result) => <Loaded {...actions} {...result} reload={() => setAttempt(attempt + 1)} />}
    </Mine>
  );
}
