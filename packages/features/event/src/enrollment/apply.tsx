import { CloudState } from "@jiaoji/web-kit/sky";
import { useRef, useState, type ReactNode } from "react";
import type { RegistrationMine, RegistrationSubmitInput } from "@jiaoji/schema";
import { ApiFailure, errorText } from "@jiaoji/api-client";
import type { Participant } from "./data";
import { Mine, MyAnswers, type EnabledMine } from "./read";
import { AnswerSheet } from "./fields";
import { Sources } from "./sources";
import { withoutPrefill, type AdmissionContext } from "./context";
import { useAnswers, type ReturningMember } from "./answer-state";
import { Walk } from "./walk";
import { startFromInvite } from "../invite-route";
import "./enrollment.css";
import "./admission-sky.css";

type Actions = {
  busy: boolean;
  setBusy: (busy: boolean) => void;
};
type Flow = Actions & {
  code: string;
  eventId?: string;
  label: string;
  title?: string;
  reapplyHint?: string;
  approval?: boolean;
  mode?: "roster" | "pending";
  onExit?: () => void;
  onContinue: (returning?: ReturningMember) => Promise<void>;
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
type SheetProps = LoadedProps & { mine: EnabledMine; run: ReturnType<typeof useAttempt>["run"] };

function Continue({ busy, label, run, onContinue }: Flow & Pick<SheetProps, "run">) {
  return (
    <button
      type="button"
      className="ev-primary en-continue"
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
      <CloudState compact pose="cheer">
        第 {mine.form.version} 版答卷已提交。
      </CloudState>
      <AnswerSheet form={mine.form} answers={answers} />
      {children}
    </>
  );
}

function Sheet({ context, ...props }: SheetProps & { context: AdmissionContext }) {
  const { mine, run, participant, flow, reload } = props;
  const sheet = useAnswers(mine, participant, context);
  const proceed = async () => {
    if (flow) await flow.onContinue(sheet.returning);
    else reload();
  };
  if (sheet.submitted)
    return (
      <Receipt mine={mine} answers={sheet.answers}>
        {flow && <Continue {...flow} run={run} onContinue={proceed} />}
      </Receipt>
    );
  async function submit() {
    await sheet.submit();
    await proceed();
  }
  return <Walk {...props} context={context} sheet={sheet} submit={submit} proceed={proceed} />;
}

function Editable(props: SheetProps) {
  const { mine, participant, flow } = props;
  const mapped = mine.form.questions.some((q) => q.active && q.target && q.target !== "organizer");
  const joining = flow && flow.mode !== "pending" && !mine.correction_of;
  if (!joining && !mapped) return <Sheet {...props} context={withoutPrefill} />;
  return (
    <Sources participant={participant}>{(source) => <Sheet {...props} context={source} />}</Sources>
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
  if (!mine.enabled || !mine.form.questions.some((q) => q.active))
    return flow && <Continue {...flow} run={run} />;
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
  return <Editable {...props} mine={mine} />;
}

function Loaded(props: LoadedProps) {
  const { reload, busy } = props;
  const { run, error, stale, denied } = useAttempt(props);
  return (
    <div className="en-stack en-answer">
      {error && (
        <div className="en-retry">
          <CloudState compact role="alert" pose="find" className="ev-error">
            {error}
          </CloudState>
          <button type="button" className="en-link" disabled={busy} onClick={reload}>
            {stale || denied ? "重新读取最新报名表" : "放弃未保存的修改，重新读取"}
          </button>
        </div>
      )}
      {!denied && <Answers {...props} run={run} />}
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
