import {
  ContactCodeChange,
  ContactCodeKind,
  ContactCodeSettings,
  ContactImageTicket,
  Handle,
  ProfileContactSection,
  Uuid,
  type ContactCodeAudience,
  type ContactCodeSetting,
} from "@jiaoji/schema";
import { api, ApiFailure } from "./api";

export type ContactSurface =
  { handle: string; eventId?: string } | { peerId: string; eventId: string };

function contactPath(surface: ContactSurface, tail = "", ticket?: string) {
  const key =
    "handle" in surface
      ? encodeURIComponent(Handle.parse(surface.handle))
      : "by-id/" + Uuid.parse(surface.peerId);
  const search = new URLSearchParams();
  if (surface.eventId !== undefined || "peerId" in surface)
    search.set("event_id", Uuid.parse(surface.eventId));
  if (ticket !== undefined) search.set("ticket", ContactImageTicket.parse(ticket));
  return "/profiles/" + key + "/contacts" + tail + (search.size ? "?" + search : "");
}

function deadline(signal?: AbortSignal) {
  const limit = AbortSignal.timeout(15_000);
  return signal ? AbortSignal.any([signal, limit]) : limit;
}

export async function readProfileContacts(surface: ContactSurface, signal?: AbortSignal) {
  const raw = await api(contactPath(surface), "GET", undefined, deadline(signal));
  const result = ProfileContactSection.safeParse(raw);
  if (!result.success || ("peerId" in surface && surface.peerId !== result.data.peer_id))
    throw new ApiFailure("conflict", "联系信息有变化，请重新打开主页。");
  return result.data;
}

/** 只有通过权限核验的二维码有短期凭据，模板不接受外部图片地址。 */
export function contactImageUrl(surface: ContactSurface, kind: ContactCodeKind, ticket: string) {
  return "/api" + contactPath(surface, "/images/" + ContactCodeKind.parse(kind), ticket);
}

export function contactCodeUploadPath(
  kind: ContactCodeKind,
  audience: ContactCodeAudience = "connected",
) {
  return (
    "/me/contact-qrs/" + ContactCodeKind.parse(kind) + "?audience=" + encodeURIComponent(audience)
  );
}

export async function readContactCodeSettings(signal?: AbortSignal) {
  const raw = await api("/me/contact-qrs/settings", "GET", undefined, deadline(signal));
  const settings = ContactCodeSettings.safeParse(raw);
  if (!settings.success) throw new ApiFailure("unavailable", "二维码设置暂时无法读取，请重试。");
  return settings.data;
}

export async function changeContactCodeAudience(
  userId: string,
  item: ContactCodeSetting,
  audience: ContactCodeAudience,
  signal?: AbortSignal,
) {
  const input = ContactCodeChange.parse({
    expected_user_id: userId,
    revision: item.revision,
    audience,
  });
  const raw = await api(
    "/me/contact-qrs/" + ContactCodeKind.parse(item.kind),
    "PATCH",
    input,
    deadline(signal),
  );
  const latest = ContactCodeSettings.safeParse(raw);
  if (
    !latest.success ||
    latest.data.user_id !== userId ||
    !latest.data.items.some((v) => v.kind === item.kind && v.audience === audience && !v.legacy)
  )
    throw new ApiFailure("conflict", "二维码设置有变化，请刷新后确认。");
  return latest.data;
}

export async function disconnectFriend(grantId: string, signal?: AbortSignal) {
  await api("/contacts/friends/" + Uuid.parse(grantId), "DELETE", undefined, deadline(signal));
}
