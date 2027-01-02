import { CloudState } from "@jiaoji/web-kit/sky";
import { useRef, useState } from "react";
import { activityAction } from "../activity-api";
import { ApiFailure, errorText } from "@jiaoji/api-client";
export { closed } from "../activity-state";

/** 失败时保留输入。无权限、状态冲突时立即重新读取，以最新服务结果为准。 */
export function useAct(eventId: string, activityId: string, onChange: () => Promise<unknown>) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function act(action: string, input: unknown, success = "") {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await activityAction(eventId, activityId, action, input);
      await onChange();
      setNotice(success);
      return true;
    } catch (failure) {
      setError(errorText(failure));
      if (
        failure instanceof ApiFailure &&
        ["conflict", "forbidden", "unauthorized", "not_found"].includes(failure.code)
      )
        await onChange();
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { act, busy, alert: actionFeedback(error, notice) };
}

function actionFeedback(error: string, notice: string) {
  if (error)
    return (
      <CloudState compact className="ac-error" role="alert">
        {error}
      </CloudState>
    );
  return notice ? (
    <CloudState compact pose="cheer" className="ac-status" role="status">
      {notice}
    </CloudState>
  ) : null;
}
export type Action = ReturnType<typeof useAct>["act"];
