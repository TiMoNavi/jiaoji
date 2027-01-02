import { useEffect, useRef, useState } from "react";
import { api, ApiFailure } from "@jiaoji/api-client";
import type { OwnedEvent } from "@jiaoji/schema";
import { readOwnedEvent } from "../create-event/response";
import { deadline, useAnnouncementTask, type Author } from "./announcement-author";

export function writable(
  event: OwnedEvent,
): event is OwnedEvent & { announcement_revision: number; announcement_public: boolean } {
  return (
    typeof event.announcement_public === "boolean" &&
    Number.isSafeInteger(event.announcement_revision)
  );
}

export function publicAnnouncement(event: OwnedEvent) {
  return !!event.announcement && event.announcement_public !== false;
}

export function recipients(event: OwnedEvent) {
  return (
    event.announcement_recipient_count ?? Math.max(0, event.member_count - Number(!event.is_owner))
  );
}

export function changedAnnouncement(before: OwnedEvent, after: OwnedEvent) {
  return (
    before.id !== after.id ||
    before.announcement !== after.announcement ||
    publicAnnouncement(before) !== publicAnnouncement(after) ||
    before.announcement_revision !== after.announcement_revision
  );
}

export function announcementRequest(event: OwnedEvent, value: string, publish = false) {
  const announcement = value.trim();
  return {
    announcement,
    announcement_public: !!announcement && publish,
    announcement_revision: event.announcement_revision,
  };
}

type Request = ReturnType<typeof announcementRequest>;
export type Confirmation = { saved: OwnedEvent; checked: boolean; scopeOnly: boolean };
type Actions = {
  author: Author;
  signal: AbortSignal;
  checking: () => void;
  update: (event: OwnedEvent) => void;
};

function matches(event: OwnedEvent, attempt: Request) {
  return (
    event.status === "published" &&
    event.announcement === attempt.announcement &&
    event.announcement_public === attempt.announcement_public &&
    attempt.announcement_revision !== undefined &&
    event.announcement_revision === attempt.announcement_revision + 1
  );
}

/** 网络中断时只核对当前公告。只有本人再次点击才会重新提交。 */
export async function submitAnnouncement(initial: OwnedEvent, attempt: Request, actions: Actions) {
  if (!writable(initial)) throw new Error("无法核对公告可见范围，请刷新后再试。");
  const { author, signal } = actions;
  const path = "/events/" + initial.id;
  const scopeOnly = attempt.announcement === initial.announcement;
  const expected_user_id = await author(signal);
  const body = { ...attempt, expected_user_id };
  let checked = false;
  let saved;
  try {
    saved = readOwnedEvent(await api(path, "PATCH", body, deadline(signal)), initial.id);
    if (!matches(saved, attempt)) throw new ApiFailure("network", "未收到完整的回执");
  } catch (error) {
    if (
      !(error instanceof ApiFailure) ||
      !["network", "internal", "unavailable", "conflict"].includes(error.code)
    )
      throw error;
    signal.throwIfAborted();
    checked = true;
    actions.checking();
    await author(signal);
    saved = readOwnedEvent(await api(path, "GET", undefined, deadline(signal)), initial.id);
  }
  await author(signal);
  signal.throwIfAborted();
  actions.update(saved);
  if (!matches(saved, attempt)) throw new Error("未核对到这次修改，请查看最新通知后再试。");
  return { saved, checked, scopeOnly };
}

/** 核对账号期间可能已经收到另一位管理员的下一版，旧回执不能覆盖实时更新。 */
export function reconcile(current: OwnedEvent, saved: OwnedEvent, update: Actions["update"]) {
  if (
    current.id !== saved.id ||
    !writable(saved) ||
    !writable(current) ||
    current.announcement_revision > saved.announcement_revision ||
    (current.announcement_revision === saved.announcement_revision &&
      changedAnnouncement(current, saved))
  )
    throw new Error("公告又有变动，请重新打开核对。");
  if (changedAnnouncement(current, saved)) update(saved);
}

export function useDelivery(
  initial: OwnedEvent,
  event: OwnedEvent,
  onChange: Actions["update"],
  author: Author,
) {
  const [sent, confirm] = useState<Confirmation>();
  const [checking, indicate] = useState(false);
  const task = useAnnouncementTask();
  const latest = useRef(event);
  useEffect(() => {
    latest.current = event;
  }, [event]);
  function send(attempt: Request) {
    if (sent) return;
    void task.run(async (signal) => {
      indicate(false);
      const checking = () => indicate(true);
      const update = (saved: OwnedEvent) => reconcile(latest.current, saved, onChange);
      const receipt = await submitAnnouncement(initial, attempt, {
        author,
        signal,
        update,
        checking,
      });
      if (!signal.aborted) confirm(receipt);
    });
  }
  return { ...task, sent, send, checking: task.busy && checking };
}
