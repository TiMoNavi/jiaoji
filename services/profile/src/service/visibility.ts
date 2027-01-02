import type { ProfilePreviewQuery, Viewer } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { ProfileService } from "../service";
import type { ProfileRoutesOptions } from "../index";
import { projectPage } from "./photo-view";

type Relationships = Pick<ProfileRoutesOptions, "contacts" | "signups">;
async function activePair(options: Relationships, eventId: string, a: string, b: string) {
  if (!options.signups.activeMembers)
    throw new AppError("unavailable", "暂时无法核对本场成员，请稍后重试");
  const { ids } = await options.signups.activeMembers({ event_id: eventId });
  return ids.includes(a) && ids.includes(b);
}
async function audienceFor(
  options: Relationships,
  viewerId: string | null,
  ownerId: string,
  eventId?: string,
): Promise<Viewer | null> {
  if (viewerId === ownerId) return { kind: "owner" };
  if (!viewerId) return eventId ? null : { kind: "anyone" };
  if (eventId && !(await activePair(options, eventId, viewerId, ownerId))) return null;
  const shared =
    eventId ?? (await options.signups.sharedEvent({ a: viewerId, b: ownerId })).event_id;
  const connected = await options.contacts
    .connected({ a: viewerId, b: ownerId })
    .then((result) => result.connected)
    .catch(() => false);
  if (connected) return { kind: "connected", ...(shared ? { eventId: shared } : {}) };
  return shared ? { kind: "event", eventId: shared } : { kind: "member" };
}

export async function publishedView(
  service: ProfileService,
  options: Relationships,
  viewerId: string | null,
  ownerId: string,
  eventId?: string,
) {
  const viewer = await audienceFor(options, viewerId, ownerId, eventId);
  if (!viewer) return null;
  const publicOnly = viewer.kind !== "owner" && !viewer.eventId;
  const page = await service.published(ownerId, publicOnly);
  if (!page) return null;
  return { profile: projectPage(page, viewer, viewer.kind === "anyone"), viewer: viewer.kind };
}

export async function previewView(
  service: ProfileService,
  options: Relationships,
  userId: string,
  input: ProfilePreviewQuery,
) {
  if (input.event_id && !(await activePair(options, input.event_id, userId, userId))) {
    throw new AppError("forbidden", "入场后才能核对此场成员可见的内容");
  }
  const viewer: Viewer = { kind: input.view, eventId: input.event_id };
  const selected = await service.forEvent(
    userId,
    options.signups.standing ? input.event_id : undefined,
  );
  const page =
    input.version === "published"
      ? await selected.published(userId, input.view === "anyone")
      : (await selected.view(userId)).profile;
  if (!page) throw new AppError("not_found", "此范围没有已发布的主页，请先核对发布设置");
  return {
    profile: projectPage(page, viewer, input.view === "anyone", input.version === "draft"),
    viewer: viewer.kind,
    version: input.version,
  };
}
