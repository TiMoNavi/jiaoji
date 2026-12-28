import { errorText } from "@jiaoji/api-client";
import { fromInvite } from "./data";
import { useState } from "react";
import { Mine, MyAnswers } from "./read";
import { EnrollmentStep } from "./apply";
import { Leave } from "./details";
import { refreshInvitation } from "../invite-route";

type Props = { code: string; busy: boolean; setBusy: (busy: boolean) => void; applied: boolean };

function Review({ code, busy, setBusy, eventId }: Omit<Props, "applied"> & { eventId: string }) {
  const refresh = () => refreshInvitation(code);
  return (
    <>
      <Mine code={code} eventId={eventId}>
        {({ mine, participant }) =>
          mine.enabled && !mine.complete ? (
            <div className="en-stack">
              <p>报名题已更新。请补齐必答题，方便主办方审批。</p>
              <EnrollmentStep
                code={code}
                eventId={eventId}
                busy={busy}
                setBusy={setBusy}
                onContinue={async () => refresh()}
                mode="pending"
                label="刷新进度"
              />
            </div>
          ) : (
            <MyAnswers mine={mine} participant={participant} />
          )
        }
      </Mine>
      <Leave eventId={eventId} pending busy={busy} setBusy={setBusy} onLeave={refresh} />
    </>
  );
}

export function Pending({ code, busy, setBusy, applied }: Props) {
  const [eventId, setEventId] = useState("");
  const [error, setError] = useState("");
  async function review() {
    setBusy(true);
    setError("");
    try {
      setEventId((await fromInvite(code)).eventId);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="en-stack en-pending">
      <p>{applied ? "申请已提交。" : ""}等待主办方通过，获批后即可进入这场活动。</p>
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
        <Review code={code} eventId={eventId} busy={busy} setBusy={setBusy} />
      ) : (
        <button type="button" className="en-link" disabled={busy} onClick={() => void review()}>
          我的答卷与撤回申请
        </button>
      )}
    </div>
  );
}
