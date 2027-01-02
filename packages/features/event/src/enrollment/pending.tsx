import { CloudState, Cloud } from "@jiaoji/web-kit/sky";
import { errorText } from "@jiaoji/api-client";
import { fromInvite, type Participant } from "./data";
import type { RegistrationMine } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import { Mine, MyAnswers } from "./read";
import { EnrollmentStep } from "./apply";
import { Leave } from "./details";
import { refreshInvitation } from "../invite-route";

type Props = {
  code: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  waitlisted: boolean;
  queueEnabled: boolean;
};

type ReviewProps = Props & { eventId: string; fill: () => void };
type AnswerProps = Pick<ReviewProps, "waitlisted" | "fill" | "busy"> & {
  mine: RegistrationMine;
  participant: Participant;
};

export function WaitingAnswers({ mine, participant, waitlisted, fill, busy }: AnswerProps) {
  const incomplete = mine.enabled && !mine.complete;
  return (
    <>
      {incomplete && (
        <p>报名题已更新。请补齐新版必答题，{waitlisted ? "才能补上名额。" : "方便主办方审核。"}</p>
      )}
      <MyAnswers
        mine={mine}
        participant={participant}
        busy={busy}
        onFill={incomplete ? fill : undefined}
      />
    </>
  );
}

function Review({ code, busy, setBusy, eventId, fill, waitlisted }: ReviewProps) {
  const refresh = () => refreshInvitation(code);
  return (
    <>
      <Mine code={code} eventId={eventId}>
        {(result) => <WaitingAnswers {...result} waitlisted={waitlisted} fill={fill} busy={busy} />}
      </Mine>
      <Leave
        eventId={eventId}
        pending
        waitlisted={waitlisted}
        busy={busy}
        setBusy={setBusy}
        onLeave={refresh}
      />
    </>
  );
}

function useReview({ code }: Props) {
  const [eventId, setEventId] = useState("");
  const [error, setError] = useState("");
  const [version, retry] = useState(0);
  useEffect(() => {
    let current = true;
    setError("");
    setEventId("");
    fromInvite(code).then(
      (result) => {
        if (current) setEventId(result.eventId);
      },
      (failure) => {
        if (current) setError(errorText(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [code, version]);
  return { eventId, error, review: () => retry(version + 1) };
}

type ProgressProps = { props: Props; state: ReturnType<typeof useReview>; fill: () => void };

function Progress({ props, state, fill }: ProgressProps) {
  const { code, busy, waitlisted, queueEnabled } = props;
  const { eventId, error, review } = state;
  return (
    <div className="en-stack en-pending">
      <Cloud pose="sleep" className="sky-float" />
      <p>
        {waitlisted
          ? "你还在候补，暂时不能入场。补上名额后会收到站内通知。"
          : "申请正等待主办方审核。"}
        {!waitlisted && queueEnabled && "通过时如名额已满，会先排候补。"}
      </p>
      <button
        type="button"
        disabled={busy}
        className="ev-primary"
        onClick={() => refreshInvitation(code)}
      >
        刷新进度
      </button>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
      {eventId ? (
        <Review {...props} eventId={eventId} fill={fill} />
      ) : error ? (
        <button type="button" className="en-link" disabled={busy} onClick={() => void review()}>
          重新读取答卷与报名记录
        </button>
      ) : (
        <CloudState compact role="status">
          正在读取报名信息…
        </CloudState>
      )}
    </div>
  );
}

export function Pending(props: Props) {
  const state = useReview(props);
  const [filling, setFilling] = useState(false);
  if (!filling) return <Progress props={props} state={state} fill={() => setFilling(true)} />;
  return (
    <EnrollmentStep
      code={props.code}
      eventId={state.eventId}
      busy={props.busy}
      setBusy={props.setBusy}
      onContinue={async () => refreshInvitation(props.code)}
      onExit={() => setFilling(false)}
      mode="pending"
      label="刷新进度"
    />
  );
}
