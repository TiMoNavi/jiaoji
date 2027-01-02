import { ApiFailure } from "@jiaoji/api-client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  contactCardText,
  openingTopics,
  reviewPeer,
  visibleWrite,
  type Relationship,
} from "@jiaoji/web-kit/contacts";
import { reviewVisible } from "@jiaoji/web-kit/lib/visible-review";
import { revoked } from "../discover/portrait";
import {
  asPeer,
  IntroductionCheckFailed,
  loadAuthorized,
  type Authorized,
  type Source,
} from "../person-access";
import { requestProblem, resendLimitReached } from "./requests";

type Mode = "compose" | "append" | "accept";
export type Access =
  | { phase: "checking" | "posting" | "expired" }
  | { phase: "ready"; name: string; topics: string[]; version: number; relation: Relationship }
  | { phase: "limited"; message: string }
  | { phase: "recheck"; message: string; inbox?: boolean };

function visible(state: Access) {
  return state.phase === "checking" || state.phase === "ready";
}

// 可见时定期复核。只用本次授权返回的姓名和开场资料，旧请求不能解除失败状态或恢复已撤回的申请。
export function reviewed(state: Access, detail: Authorized, relation: Relationship): Access {
  if (!visible(state)) return state;
  const name = contactCardText(detail.brief.name) || "本场成员";
  const topics = openingTopics(detail);
  const version = detail.page.meta.publishedNo!;
  if (
    state.phase === "ready" &&
    state.name === name &&
    state.version === version &&
    JSON.stringify(state.relation) === JSON.stringify(relation) &&
    JSON.stringify(state.topics) === JSON.stringify(topics)
  )
    return state;
  return { phase: "ready", name, topics, version, relation };
}

const notSent = {
  compose: "本次申请没有发出，理由已保留。",
  append: "补充的留言没有发出，文字已保留。",
  accept: "尚未同意这条申请，请重新核对。",
};
export function accessFailure(error: unknown, mode: Mode, posting = false): Access {
  if (
    resendLimitReached(error) ||
    (mode === "compose" && posting && error instanceof ApiFailure && error.code === "rate_limited")
  )
    return { phase: "limited", message: requestProblem(error) };
  if (revoked(error)) return { phase: "expired" };
  if (!posting || error instanceof IntroductionCheckFailed)
    return {
      phase: "recheck",
      message: "暂时无法核对这条推荐。" + (posting ? notSent[mode] : "请重新核对或稍后再试。"),
    };
  // 写入后连接中断时，不能说“没有发出”，也不能自动再次提交。
  return { phase: "recheck", message: requestProblem(error), inbox: true };
}

type Change = (next: Access | ((state: Access) => Access)) => void;
function useReview(source: Source, mode: Mode, enabled: boolean, change: Change) {
  const {
    eventId,
    person: { id, recommendation_id },
  } = source;
  const read = useEffectEvent((signal: AbortSignal) =>
    reviewPeer({ ref: asPeer(source), read: (limit) => loadAuthorized(source, limit) }, signal),
  );
  useEffect(() => {
    if (!enabled) return;
    return reviewVisible({
      read: (signal) => read(signal),
      accept({ profile, relation }) {
        change((state) => reviewed(state, profile, relation));
        return true;
      },
      fail(error) {
        change((state) => (visible(state) ? accessFailure(error, mode) : state));
      },
      conceal() {
        change((state) => (visible(state) ? { phase: "checking" } : state));
      },
    });
  }, [eventId, id, recommendation_id, mode, enabled, change]);
}

function usePosting(state: Access, mode: Mode, change: Change) {
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  return async function post<T>(
    send: (signal: AbortSignal) => Promise<T>,
    finish: (value: T) => void,
  ) {
    if (active.current || state.phase !== "ready" || document.hidden) return;
    const controller = (active.current = new AbortController());
    change({ phase: "posting" });
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
      const result = await visibleWrite(signal, send);
      if (!controller.signal.aborted) finish(result);
    } catch (error) {
      if (!controller.signal.aborted) change(accessFailure(error, mode, true));
    } finally {
      active.current = null;
    }
  };
}

export function usePanelAccess(source: Source, mode: Mode, onExpired?: () => void) {
  const [state, change] = useState<Access>({ phase: "checking" });
  const expire = useEffectEvent(() => onExpired?.());
  useEffect(() => {
    if (state.phase === "expired") expire();
  }, [state.phase]);
  useReview(source, mode, visible(state), change);
  const operation = state.phase === "ready" && state.relation.kind === "incoming" ? "accept" : mode;
  const post = usePosting(state, operation, change);
  const retry = () => change({ phase: "checking" });
  return { state, post, retry, busy: state.phase === "posting" };
}
