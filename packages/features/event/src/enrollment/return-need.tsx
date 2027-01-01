import { Cloud } from "@jiaoji/web-kit/sky";
import { useEffect, useRef, useState } from "react";
import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { errorText } from "@jiaoji/api-client";
import type { NeedVisibility } from "@jiaoji/schema";
import type { ReturningMember } from "./answer-state";
import { needOffer, sendNeed } from "./need";
import { useEnrollmentViewport } from "./viewport";

type Props = {
  member: ReturningMember;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  finish: () => void;
};

function useOffer(member: ReturningMember) {
  const [attempt, retry] = useState(0);
  const [visibility, setVisibility] = useState<NeedVisibility | null>();
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    needOffer(member).then(
      (result) => {
        if (current) setVisibility(result);
      },
      (failure) => {
        if (current) setError(errorText(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [member, attempt]);
  return {
    visibility,
    setVisibility,
    error,
    setError,
    retry: () => {
      setError("");
      retry(attempt + 1);
    },
  };
}

function useNeed({ member, setBusy, finish, busy }: Props) {
  const offer = useOffer(member);
  const [value, change] = useState("");
  const request = useRef<string>(undefined);
  const saving = useRef(false);
  async function save() {
    if (!offer.visibility || busy || saving.current) return;
    saving.current = true;
    setBusy(true);
    offer.setError("");
    try {
      request.current ??= newRequestId();
      await sendNeed(member, {
        text: value,
        visibility: offer.visibility,
        request_id: request.current,
      });
      finish();
    } catch (error) {
      offer.setError(errorText(error));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return { ...offer, value, change, save };
}

function Visibility({ state }: { state: ReturnType<typeof useNeed> }) {
  return (
    <fieldset className="en-fields">
      <legend>谁能看到这一条</legend>
      <div className="en-chips">
        {(["members", "recommendation_only"] as const).map((choice) => (
          <label key={choice} className="en-chip">
            <input
              type="radio"
              name="en-visibility"
              checked={state.visibility === choice}
              onChange={() => state.setVisibility(choice)}
            />
            <span>{choice === "members" ? "同场的人能看到" : "只给推荐用"}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Question({ state }: { state: ReturnType<typeof useNeed> }) {
  return (
    <>
      <label>
        这场想找什么样的人？
        <textarea
          value={state.value}
          maxLength={300}
          rows={3}
          placeholder="比如，熟悉上海老街的人"
          onChange={(e) => state.change(e.target.value)}
        />
      </label>
      <p className="en-muted">
        这一步选填，单独保存到本场需要。不会交给主办方作答卷，活动结束后失效。
      </p>
      <Visibility state={state} />
      <button
        type="button"
        className="ev-primary"
        disabled={!state.value.trim()}
        onClick={() => void state.save()}
      >
        保存本场需要
      </button>
    </>
  );
}

export function ReturnNeed(props: Props) {
  const frame = useEnrollmentViewport<HTMLFieldSetElement>();
  const state = useNeed(props);
  const { visibility, error } = state;
  return (
    <fieldset className="en-fields en-stack en-return" disabled={props.busy} ref={frame}>
      <Cloud pose="cheer" className="sky-float" />
      <p className="en-eyebrow">已入场 · 仅限本场</p>
      {visibility && <Question state={state} />}
      {visibility === null && <p>本场已有需要或已结束，无需再填。</p>}
      {visibility === undefined && !error && <p role="status">正在核对本场需要…</p>}
      {error && (
        <p className="ev-error" role="alert">
          {error}
        </p>
      )}
      {error && visibility === undefined && (
        <button type="button" className="en-link" onClick={state.retry}>
          重新读取本场需要
        </button>
      )}
      <button type="button" className="ev-ghost" onClick={props.finish}>
        {visibility ? "还没想好，跳过" : "继续"}
      </button>
    </fieldset>
  );
}
