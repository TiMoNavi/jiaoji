import { useState } from "react";
import { activityAction } from "../activity-api";
import { errorText } from "@jiaoji/api-client";
/** 做一个动作、刷新、出错时提示 */
export function useAct(eventId: string, activityId: string, onChange: () => Promise<unknown>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function act(action: string, input: unknown) {
    setBusy(true);
    setError("");
    try {
      await activityAction(eventId, activityId, action, input);
      await onChange();
      return true;
    } catch (failure) {
      setError(errorText(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const alert = error && (
    <p role="alert" className="ev-error">
      {error}
    </p>
  );
  return { act, busy, alert };
}
export const closed = (open: boolean, closesAt: string | null) =>
  !open || (closesAt !== null && Date.parse(closesAt) < Date.now());

export const deadline = (closesAt: string | null) =>
  closesAt &&
  `截止：${new Date(closesAt).toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" })}`;
