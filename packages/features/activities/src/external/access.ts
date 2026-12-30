import { api } from "@jiaoji/api-client";
import {
  Uuid,
  type ActivityList,
  type MemberHome,
  type MyHome,
  type WindowApproval,
} from "@jiaoji/schema";
import { matchesPageAccount } from "@jiaoji/web-kit/lib/session";
import { avatarUrl } from "@jiaoji/web-kit/lib/me";
import { stageOf } from "../activity-state";
import type { MemberPage } from "../module-pages";
import { approved, permissionsOf, type WindowActivity } from "./view";
import { prepareInput, type Choices, type WindowInput } from "./input";

export type WindowProps = MemberPage<WindowActivity>;
export type Opened = {
  input: WindowInput;
  userId: string;
  approval: WindowApproval;
  item: WindowActivity;
};
const stale = () => new Error("账号或开放状态已变化，请刷新后再试。");

export function usableWindow(item: WindowActivity, ended: boolean) {
  return (
    !item.data.unavailable &&
    item.data.commit_scope &&
    approved(item, item.data.window) &&
    stageOf(item, ended) === "active"
  );
}

export function checkedItem(items: ActivityList["items"], before: WindowActivity) {
  const item = items.find((x): x is WindowActivity => x.id === before.id && x.kind === before.kind);
  if (
    !item ||
    item.version !== before.version ||
    item.data.commit_scope !== before.data.commit_scope ||
    !usableWindow(item, false)
  )
    throw stale();
  return item;
}

async function thumbnail(home: MyHome, signal: AbortSignal) {
  const path = home.has_avatar && avatarUrl(home.handle, home.avatar_version);
  if (!path) return;
  const response = await fetch(path, {
    mode: "same-origin",
    redirect: "error",
    signal,
    cache: "no-store",
  });
  if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "image/jpeg")
    throw new Error("未能核对头像，请稍后重试。");
  const blob = await response.blob();
  if (blob.size > 1024 * 1024) throw new Error("头像过大，请不带头像打开。");
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 48;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("未能准备头像，请不带头像打开。");
    context.drawImage(bitmap, 0, 0, 48, 48);
    return canvas.toDataURL("image/jpeg", 0.75).split(",")[1];
  } finally {
    bitmap.close();
  }
}

async function personFor(item: WindowActivity, choices: Choices, id: string, signal: AbortSignal) {
  const permissions = permissionsOf(item);
  const nickname = choices.nickname && permissions.includes("self.nickname");
  const avatar = choices.avatar && permissions.includes("self.avatar");
  if (!nickname && !avatar) return;
  const home = await api<MyHome>("/me", "GET", undefined, signal);
  if (home.id !== id) throw stale();
  const person: WindowInput["self"] = {};
  if (nickname) person.nickname = home.display_name;
  if (avatar) person.avatar = await thumbnail(home, signal);
  return person;
}

async function account(signal: AbortSignal) {
  const { id } = await api<{ id: string }>("/account/me", "GET", undefined, signal);
  if (!Uuid.safeParse(id).success || !matchesPageAccount(id)) throw stale();
  return id;
}

export async function openWindow(
  props: WindowProps,
  choices: Choices,
  cancel: AbortSignal,
): Promise<Opened> {
  const { eventId, activity } = props;
  if (!usableWindow(activity, props.ended) || !Uuid.safeParse(eventId).success) throw stale();
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(10000)]);
  const userId = await account(signal);
  const needsEvent = permissionsOf(activity).some((key) => key.startsWith("event."));
  const [home, person] = await Promise.all([
    needsEvent ? api<MemberHome>(`/events/${eventId}/home`, "GET", undefined, signal) : undefined,
    personFor(activity, choices, userId, signal),
  ]);
  if (home && (home.event_id !== eventId || home.ended)) throw stale();
  // 取图或等活动资料时可能已经换号、退场或撤权。只交付最后一次核准的本人记录。
  const fresh = await api<ActivityList>(`/events/${eventId}/activities`, "GET", undefined, signal);
  const item = checkedItem(fresh.items, activity);
  const approval = item.data.window;
  if (
    !approval ||
    userId !== (await account(signal)) ||
    signal.aborted ||
    !usableWindow(item, props.ended)
  )
    throw stale();
  return { userId, item, approval, input: prepareInput(item, choices, home, person) };
}
