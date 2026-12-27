/**
 * 分享出去的东西：邀请页和活动海报。活动内容问 event，报没报名问 signup，
 * 图片放对象存储；这个服务自己不存任何记录。
 */
import { memberCan } from "@jiaoji/policy";
import {
  posterKey,
  type EVENT_INTERNAL,
  type EventDuty,
  type EventRole,
  type InternalApi,
  type MemberState,
  type PublicEvent,
  type SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import { AppError, type ObjectStore } from "@jiaoji/server";
import { randomUUID } from "node:crypto";

export type ShareEvents = Pick<
  InternalApi<typeof EVENT_INTERNAL>,
  "invite" | "poster" | "readPoster" | "setPoster"
>;
export type ShareSignups = Pick<InternalApi<typeof SIGNUP_INTERNAL>, "membership" | "counts">;

const notFound = () => new AppError("not_found", "活动不存在");

async function inviteOf(events: ShareEvents, code: string) {
  const { invite } = await events.invite({ code });
  if (!invite) throw new AppError("not_found", "邀请码无效");
  return invite;
}

function invitationReader(events: ShareEvents, signups: ShareSignups) {
  return {
    async publicByCode(code: string, userId: string | null): Promise<PublicEvent> {
      const { id, ...invite } = await inviteOf(events, code);
      const [{ items }, member] = await Promise.all([
        signups.counts({ event_ids: [id] }),
        userId ? signups.membership({ event_id: id, user_id: userId }).then((r) => r.member) : null,
      ]);
      const { capacity } = invite.info;
      const manager = memberCan(member, "manage");
      return {
        ...invite,
        full: capacity !== null && (items[0]?.active ?? 0) >= capacity,
        viewer: userId
          ? {
              role: member ? ((manager ? "organizer" : "member") as EventRole) : null,
              duties: (member?.state === "active" ? member.duties : []) as EventDuty[],
              state: (member?.state as MemberState | undefined) ?? null,
              event_id: member?.role === "organizer" || member?.state === "active" ? id : null,
            }
          : null,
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
    if (invite.settings.poster_id !== id) throw notFound();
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
    async poster(id: string, source: PosterSource) {
      const eventId = await currentPoster(events, source, id);
      if (!objects) throw new AppError("unavailable", "图片存储暂不可用，请稍后重试");
      const image = await objects.get(posterKey(eventId, id));
      if (!image) throw notFound();
      // 读取图片期间，入场资格、邀请码和当前海报都可能改变。
      if ((await currentPoster(events, source, id)) !== eventId) throw notFound();
      return image;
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
