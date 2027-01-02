import {
  ApiFailure,
  contactCodeUploadPath,
  readProfileContacts,
  type ContactSurface,
} from "@jiaoji/api-client";
import { ContactCodeKind, Uuid, type ProfileContactSection } from "@jiaoji/schema";
import type { EventPeer } from "../contacts";
import { matchesPageAccount } from "../lib/session";

export type ContactPage = {
  surface: ContactSurface;
  version: number;
  owner: boolean;
  peer?: EventPeer;
  viewer?: string;
};

export function expectedContactOwner(viewer: string) {
  const id = Uuid.safeParse(viewer).data;
  if (!id || (typeof document !== "undefined" && !matchesPageAccount(id)))
    throw new ApiFailure("unauthorized", "账号已变化，请重新打开联系方式。");
  return id;
}

export function contactCodeWritePath(
  kind: ContactCodeKind,
  viewer: string,
  method: "PUT" | "DELETE",
) {
  const id = expectedContactOwner(viewer);
  const path =
    method === "PUT"
      ? contactCodeUploadPath(kind) + "&"
      : "/me/contact-qrs/" + ContactCodeKind.parse(kind) + "?";
  return path + "expected_user_id=" + encodeURIComponent(id);
}

export function changedContacts() {
  return new ApiFailure("conflict", "联系方式或申请已变化，请重新打开主页。");
}

export function panelKey(panel: ProfileContactSection) {
  const { viewer_id, peer_id, event_id, state, grant_id, supplemented, pub_no } = panel;
  return [viewer_id, peer_id, event_id, state, grant_id, supplemented, pub_no].join("/");
}

export async function readPanel(page: ContactPage, signal: AbortSignal) {
  const panel = await readProfileContacts(page.surface, signal);
  signal.throwIfAborted();
  if (page.version !== panel.pub_no || page.owner !== (panel.state === "self"))
    throw changedContacts();
  if (page.peer && (panel.peer_id !== page.peer.targetId || panel.state === "guest"))
    throw changedContacts();
  if (page.viewer && panel.viewer_id !== page.viewer)
    throw new ApiFailure("unauthorized", "登录账号已变化，请重新打开主页。");
  if (panel.state !== "guest" && (!panel.viewer_id || !matchesPageAccount(panel.viewer_id)))
    throw new ApiFailure("unauthorized", "登录账号已变化，请重新打开主页。");
  return panel;
}

/** 仅在当前主页核对过同场的申请入口才声明来源。原推荐必须继续用原编号。 */
export function applicationPeer(page: ContactPage, panel: ProfileContactSection): EventPeer {
  const { state, event_id: eventId, peer_id: targetId } = panel;
  if (state !== "available" || !targetId || !eventId) throw changedContacts();
  if (page.peer) {
    if (page.peer.eventId !== eventId || page.peer.targetId !== targetId) throw changedContacts();
    if (page.peer.recommendationId !== undefined) return page.peer;
  }
  return { eventId, targetId, origin: "profile" };
}

export async function confirmPanel(
  page: ContactPage,
  current: ProfileContactSection,
  signal: AbortSignal,
) {
  const latest = await readPanel(page, signal);
  if (panelKey(latest) !== panelKey(current)) throw changedContacts();
  return latest;
}

export function maskedItems(panel?: ProfileContactSection) {
  return !panel || panel.state === "self" ? [] : panel.items.map(({ kind }) => ({ kind }));
}
