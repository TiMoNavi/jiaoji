import { Handle, InviteCode, posterData, type EventArtwork } from "@jiaoji/schema";
import { truncate } from "./text-layout";

export type PosterArt = {
  readonly shape: "circle" | "ellipse" | "path" | "rect";
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeOpacity?: number;
};

type Column = { label: string; main: string; sub: string };
export interface PosterDescription {
  id: string;
  name: string;
  host: string;
  badge: string;
  fields: {
    organizer: string;
    title: string;
    subtitle: string;
    tags: string;
    body: readonly string[];
  };
  info: { layout: "columns"; columns: readonly Column[] } | { layout: "people"; heading: string };
  ticket: {
    destination: "invite" | "target";
    scan: string;
    meta: string;
    large: string;
    size: number;
    spacing: number;
  };
  art: readonly PosterArt[];
}

export type Credit = { name: string; work?: string; avatar?: string };

export function posterHandle(path?: string | null) {
  if (typeof path !== "string") return;
  const account = /^\/api\/avatars\/([a-z0-9-]+)(?:\?v=[1-9]\d{0,15})?$/.exec(path);
  return account && Handle.safeParse(account[1]).data;
}

export function posterAvatar(path?: string | null) {
  return path && posterHandle(path) ? path : undefined;
}

export function posterBackgroundPath(path?: string | null) {
  if (!path) return null;
  if (/^\/api\/(?:invites|events)\/[\w-]+\/poster\/[\w-]+$/.test(path)) return path;
  if (typeof window !== "undefined" && path.startsWith("blob:" + window.location.origin + "/"))
    return path;
  return null;
}

const previews = { card: "?preview=card", screen: "?preview=screen" };

export function posterPreview(path: string | null, size: keyof typeof previews) {
  const original = posterBackgroundPath(path);
  return original?.startsWith("/api/") ? original + previews[size] : original;
}

// 只有屏幕预览会进入导出的 SVG。只剥去这一种完整后缀，再按原图规则校验。
export function originalPosterBackground(href: string | null) {
  if (href?.startsWith("/api/") && href.endsWith(previews.screen))
    return posterBackgroundPath(href.slice(0, -previews.screen.length));
  return posterBackgroundPath(href);
}

export interface PosterSource {
  host: string;
  values: Readonly<Record<string, string | undefined>>;
  lists: Readonly<Record<string, readonly string[]>>;
  links: Partial<Record<"invite" | "target", string | null>>;
  background?: string | null;
  artwork?: EventArtwork;
  /** 仅用于核对同名更替等变化，永远不进入画布或二维码。 */
  revision?: string;
  credits?: readonly Credit[];
  total?: number;
  vacancies?: readonly string[];
}

const catalog: readonly PosterDescription[] = Object.values(posterData);

export function posterChoices(host: string) {
  return catalog
    .filter((item) => item.host === host)
    .sort(
      (a, b) => Number(b.id === host) - Number(a.id === host) || a.id.localeCompare(b.id, "en"),
    );
}

export function descriptionFor(host: string, id?: string) {
  const choices = posterChoices(host);
  const found = id ? choices.find((item) => item.id === id) : choices[0];
  if (!found) throw Error("没有找到这份海报说明，请刷新后重试");
  return found;
}

// 原作品与昵称可能早于提交校验。只取允许的文字，含联系方式或外部地址的整项不印。
export function posterText(value?: string) {
  if (!value) return "";
  const normalized = value.normalize("NFKC").replace(/[\p{C}\p{Z}]/gu, "");
  if (!normalized || /@|(?:https?|tel|mailto):|www\.|CONTACT_[A-Z_]+/iu.test(normalized)) return "";
  if (/(?:\d[.()_-]*){7}/u.test(normalized)) return "";
  if (/(?:wx|vx)(?:[:._=-][\w-]+|(?=\w*\d)[\w-]{3,})/iu.test(normalized)) return "";
  const contact =
    /(?:微信号?|wechat|weixin|v信|qq号?|邮箱|手机号?|电话|联系方式)[:._=-]*[\w-]{3,}/iu;
  return contact.test(normalized) ? "" : value;
}

export function posterModel(source: PosterSource, description: PosterDescription) {
  if (source.host !== description.host) throw Error("请重新选择适用于当前内容的海报");
  const { fields, info, ticket } = description;
  const text = (key: string) => posterText(source.values[key]);
  const columns =
    info.layout === "columns"
      ? info.columns.map((column) => ({
          label: column.label,
          main: text(column.main),
          sub: text(column.sub),
        }))
      : [];
  const credits = (source.credits ?? []).flatMap(({ name, work, avatar }) => {
    const safe = posterText(name);
    return safe ? [{ name: safe, work: posterText(work), avatar: posterAvatar(avatar) }] : [];
  });
  return {
    description,
    columns,
    credits,
    title: text(fields.title),
    organizer_name: text(fields.organizer),
    subtitle: text(fields.subtitle),
    keywords: (source.lists[fields.tags] ?? []).map(posterText).filter(Boolean),
    descriptionText: posterText(fields.body.map(text).filter(Boolean).join(" · ")),
    heading: info.layout === "people" ? text(info.heading) : "",
    hidden: Math.max(0, (source.total ?? credits.length) - credits.length),
    vacancies: (source.vacancies ?? []).map(posterText).filter(Boolean),
    url: source.links[ticket.destination] ?? null,
    background: posterBackgroundPath(source.background),
    meta: truncate(text(ticket.meta), 10.4, 188),
    large:
      ticket.large === "code" && ticket.destination === "invite"
        ? (InviteCode.safeParse(source.values.code).data ?? text(ticket.large))
        : text(ticket.large),
  };
}
export type PosterModel = ReturnType<typeof posterModel>;

export function visibleCredits({ credits, hidden }: PosterModel) {
  return credits.slice(0, hidden || credits.length > 5 ? 4 : 5);
}
