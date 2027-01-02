/**
 * 分享出去的东西：邀请页和活动海报。活动内容问 event，报没报名问 signup，
 * 图片放对象存储；这个服务自己不存任何记录。
 */
import {
  EMPTY_EVENT_INFO,
  posterKey,
  type Membership,
  type EVENT_INTERNAL,
  type EventDuty,
  type InternalApi,
  type MemberState,
  type PublicEvent,
  type SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import { AppError, type ObjectStore } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import { posterPreview, type PreviewSize } from "./poster-preview";

export type ShareEvents = Pick<
  InternalApi<typeof EVENT_INTERNAL>,
  "invite" | "poster" | "readPoster" | "setPoster"
>;
export type ShareSignups = Pick<InternalApi<typeof SIGNUP_INTERNAL>, "membership" | "counts">;

const notFound = () => new AppError("not_found", "活动不存在");

async function inviteOf(events: ShareEvents, code: string) {
  const { invite } = await events.invite({ code });
  if (!invite || invite.status === "draft") throw new AppError("not_found", "邀请码无效");
  return invite;
}

type Invite = Awaited<ReturnType<typeof inviteOf>>;

async function reader(signups: ShareSignups, id: string, userId: string | null) {
  if (!userId) return null;
  const { member } = await signups.membership({ event_id: id, user_id: userId });
  if (member && member.event_id !== id) throw notFound();
  return member;
}

function viewer(id: string, member: Membership | null) {
  const active = member?.state === "active";
  return {
    role: member?.role ?? null,
    duties: (active ? member.duties : []) as EventDuty[],
    state: (member?.state as MemberState | undefined) ?? null,
    event_id: active ? id : null,
  };
}

// 邀请链接仍能辨认是哪一场。原因只给收到取消通知的本人，清空旧海报、公告和现场资料。
function cancelled(invite: Invite, member: Membership | null): PublicEvent {
  const registered = member && ["active", "pending", "waitlisted"].includes(member.state);
  return {
    status: "cancelled",
    code: invite.code,
    info: { ...EMPTY_EVENT_INFO, title: invite.info.title },
    join_policy: "open",
    people_visibility: "organizer",
    registration: "closed",
    announcement: "",
    join_deadline: null,
    settings: {
      plaza: { enabled: false, posting: "organizer" },
      album: { enabled: false },
    },
    full: false,
    viewer: registered ? { ...viewer(invite.id, member), duties: [] } : null,
    ...(registered && invite.cancellation ? { cancellation: invite.cancellation } : {}),
  };
}

function invitationReader(events: ShareEvents, signups: ShareSignups) {
  return {
    async publicByCode(code: string, userId: string | null): Promise<PublicEvent> {
      const first = await inviteOf(events, code);
      if (first.status === "cancelled")
        return cancelled(first, await reader(signups, first.id, userId));
      const [{ items }, member] = await Promise.all([
        signups.counts({ event_ids: [first.id] }),
        reader(signups, first.id, userId),
      ]);
      const latest = await inviteOf(events, code);
      const { id, ...invite } = latest;
      if (first.id !== id || first.code !== invite.code) throw notFound();
      if (invite.status === "cancelled")
        return cancelled(latest, await reader(signups, id, userId));
      const { capacity } = invite.info;
      const active = items.find((item) => item.event_id === id)?.active ?? 0;
      return {
        ...invite,
        full: capacity !== null && active >= capacity,
        viewer: userId ? viewer(id, member) : null,
      };
    },
  };
}

function posterWriter(events: ShareEvents, objects?: ObjectStore) {
  const drop = async (eventId: string, posterId: string | null | undefined) => {
    if (posterId) await objects?.delete([posterKey(eventId, posterId)]).catch(() => undefined);
  };
  return {
    /** 不给图片就是去掉海报 */
    async replacePoster(
      userId: string,
      eventId: string,
      image?: { bytes: Uint8Array; contentType: string },
    ) {
      if (!objects) throw new AppError("unavailable", "图片存储暂不可用");
      const posterId = image ? randomUUID() : null;
      if (image && posterId) {
        // 先确认能改这场活动，再收图
        await events.poster({ user_id: userId, event_id: eventId });
        await objects.put(posterKey(eventId, posterId), image.bytes, image.contentType);
      }
      const result = await events
        .setPoster({ user_id: userId, event_id: eventId, poster_id: posterId })
        .catch(async (error: unknown) => {
          await drop(eventId, posterId);
          throw error;
        });
      await drop(eventId, result.old);
      return result.event;
    },
  };
}

type PosterSource = { code: string } | { userId: string; eventId: string };

async function currentPoster(events: ShareEvents, source: PosterSource, id: string) {
  if ("code" in source) {
    const invite = await inviteOf(events, source.code);
    if (invite.status === "cancelled" || invite.settings.poster_id !== id) throw notFound();
    return invite.id;
  }
  const { poster_id } = await events.readPoster({
    user_id: source.userId,
    event_id: source.eventId,
  });
  if (poster_id !== id) throw notFound();
  return source.eventId;
}

function posterReader(events: ShareEvents, objects?: ObjectStore) {
  return {
    async poster(id: string, source: PosterSource, preview?: PreviewSize) {
      const eventId = await currentPoster(events, source, id);
      if (!objects) throw new AppError("unavailable", "图片存储暂不可用，请稍后重试");
      const image = await objects.get(posterKey(eventId, id));
      if (!image) throw notFound();
      const result = preview ? await posterPreview(image.bytes, preview) : image;
      // 读取或缩放图片期间，入场资格、邀请码和当前海报都可能改变。
      if ((await currentPoster(events, source, id)) !== eventId) throw notFound();
      return result;
    },
  };
}

export function createShareService({
  events,
  signups,
  objects,
}: {
  events: ShareEvents;
  signups: ShareSignups;
  objects?: ObjectStore;
}) {
  return {
    ...invitationReader(events, signups),
    ...posterWriter(events, objects),
    ...posterReader(events, objects),
  };
}

export type ShareService = ReturnType<typeof createShareService>;
