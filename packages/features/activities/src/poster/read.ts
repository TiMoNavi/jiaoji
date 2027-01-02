import type { ActivityList, ActivityView, Person, PosterPerson, PublicEvent } from "@jiaoji/schema";
import { InviteCode, Uuid } from "@jiaoji/schema";
import { api } from "@jiaoji/api-client";
import { matchesPageAccount } from "@jiaoji/web-kit/lib/session";
import {
  posterAvatar,
  posterPath,
  posterText,
  type PosterSource,
  type PosterTarget,
} from "@jiaoji/web-kit/poster";
import { exactActivity } from "./target";

export type Subject = {
  id: string;
  members: Person[];
  poster_members?: PosterPerson[];
  contributions?: { user_id: string; description: string }[];
};

type Material = Pick<PosterSource, "values" | "lists" | "vacancies"> & { subject: Subject };
export type Adapter = {
  host: string;
  label: string;
  help: string;
  field: string;
  material: (
    item: ActivityView,
    id: string,
    event: PublicEvent,
    zone: string,
  ) => Material | undefined;
};

type Request = {
  eventId: string;
  code: string;
  timeZone: string;
  userId: string;
  target: PosterTarget;
  adapter: Adapter;
};

export async function posterAccount(stop: AbortSignal) {
  const { id } = await api<{ id: string }>("/account/me", "GET", undefined, stop);
  if (!Uuid.safeParse(id).success || !matchesPageAccount(id))
    throw Error("登录账号已变化，请刷新页面后重试");
  return id;
}

function signatures(subject: Subject) {
  const members = new Set(subject.members.map((p) => p.user_id));
  const approved = (subject.poster_members ?? []).filter(
    (p) => members.has(p.user_id) && posterText(p.display_name),
  );
  return {
    total: members.size,
    revision: JSON.stringify(approved.map((p) => p.user_id)),
    credits: approved.map((person) => ({
      name: person.display_name,
      avatar: posterAvatar(person.avatar_url),
      work: posterText(
        subject.contributions?.find((item) => item.user_id === person.user_id)?.description,
      ),
    })),
  };
}

function label(text: string) {
  const chars = Array.from(posterText(text));
  return chars.length > 10 ? chars.slice(0, 9).join("") + "…" : chars.join("");
}

function fit(value?: string) {
  // 海报标题允许的最窄一行约 13 个全宽字符，连续的英文单词原本不能断行。
  return posterText(value).replace(
    /[a-z0-9][a-z0-9'._+-]{14,}/giu,
    (word) => word.slice(0, 14) + "…",
  );
}

export function posterContent(
  input: Request,
  event: PublicEvent,
  list: ActivityList,
): PosterSource {
  const { code, eventId, timeZone, userId, target, adapter } = input;
  if (
    event.code !== code ||
    (event.status !== undefined && event.status !== "published") ||
    event.cancellation ||
    event.viewer?.event_id !== eventId ||
    event.viewer.state !== "active" ||
    !list.participant
  )
    throw Error("邀请或入场状态已变化，请重新进入活动");
  const item = exactActivity(list.items, target);
  const result = item && adapter.material(item, target.target, event, timeZone);
  if (
    !result ||
    result.subject.id !== target.target ||
    !result.subject.members.some((person) => person.user_id === userId)
  )
    throw Error("队伍、作品或成员身份已变化，请返回活动主页查看");
  return {
    host: adapter.host,
    values: {
      ...Object.fromEntries(Object.entries(result.values).map(([key, value]) => [key, fit(value)])),
      event_title: fit(event.info.title),
    },
    lists: Object.fromEntries(
      Object.entries(result.lists).map(([key, items]) => [
        key,
        [...new Set(items.map(label).filter(Boolean))].slice(0, 4),
      ]),
    ),
    vacancies: result.vacancies,
    links: { target: new URL(posterPath(code, target), window.location.origin).href },
    ...signatures(result.subject),
  };
}

/** 票根与入场都要有效。两次核对账号，防止中途切换身份后沿用前一个人的画面。 */
export async function readPoster(input: Request, signal: AbortSignal) {
  const { code, eventId, userId } = input;
  const stop = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  if (!InviteCode.safeParse(code).success || !Uuid.safeParse(eventId).success)
    throw Error("邀请或活动已变化，请返回活动主页查看");
  const check = async () => {
    if ((await posterAccount(stop)) !== userId) throw Error("登录账号已变化，请刷新页面后重试");
  };
  await check();
  const [event, list] = await Promise.all([
    api<PublicEvent>("/invites/" + code, "GET", undefined, stop),
    api<ActivityList>(`/events/${eventId}/activities`, "GET", undefined, stop),
  ]);
  await check();
  stop.throwIfAborted();
  return posterContent(input, event, list);
}
