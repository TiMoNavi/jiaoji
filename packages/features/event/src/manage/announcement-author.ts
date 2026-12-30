import { useEffect, useRef, useState } from "react";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { EventRecap, Uuid } from "@jiaoji/schema";
import { matchesPageAccount } from "@jiaoji/web-kit/lib/session";

export function deadline(signal: AbortSignal, milliseconds = 15000) {
  return AbortSignal.any([signal, AbortSignal.timeout(milliseconds)]);
}

/** 管理员可能同为普通参加者，仅比较是否为创建者不能识别一次换号。 */
export function announcementAuthor() {
  let initial: string | undefined;
  return async (signal: AbortSignal) => {
    signal.throwIfAborted();
    const account = await api<{ id: string }>("/account/me", "GET", undefined, deadline(signal));
    signal.throwIfAborted();
    const id = Uuid.safeParse(account?.id);
    if (!id.success) throw new Error("暂时无法核对账号，请重新打开活动管理。");
    const user = id.data.toLowerCase();
    if (!matchesPageAccount(user) || (initial && user !== initial))
      throw new ApiFailure("unauthorized", "登录账号已变化，请重新打开活动管理。");
    initial = user;
    return user;
  };
}

export type Author = ReturnType<typeof announcementAuthor>;

export async function recapProposal(id: string, author: Author, signal: AbortSignal) {
  await author(signal);
  let proposal;
  try {
    const raw = await api("/events/" + id + "/recap", "POST", {}, deadline(signal, 45000));
    const source = EventRecap.parse(raw);
    const hint =
      source.source === "ai"
        ? "AI 起草，请核对日程、到场人数和作品。"
        : "先用通用草稿，请按实际情况修改。";
    proposal = { text: source.text, hint };
  } catch (error) {
    if (
      !(error instanceof ApiFailure) ||
      !["network", "upstream_failed", "rate_limited"].includes(error.code)
    )
      throw error;
    proposal = {
      text: "谢谢大家的关注，期待下次见面！",
      hint: errorText(error) + " 已改用通用草稿，请核对后发送。",
    };
  }
  await author(signal);
  return proposal;
}

export function useAnnouncementTask() {
  const active = useRef<AbortController | null>(null);
  const [busy, wait] = useState(false);
  const [issue, warn] = useState("");
  useEffect(() => () => active.current?.abort(), []);
  async function run(operation: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    warn("");
    wait(true);
    try {
      await operation(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) warn(errorText(error));
    } finally {
      active.current = null;
      if (!controller.signal.aborted) wait(false);
    }
  }
  return { busy, issue, run, clear: () => warn("") };
}
