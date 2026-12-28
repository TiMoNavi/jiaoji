import {
  matchCardText,
  Handle,
  Uuid,
  type ImageRef,
  type PersonBrief,
  type PersonDetail,
  type ProfileCandidate,
  type ProfileData,
} from "@jiaoji/schema";
import { authorized, safeText } from "../evidence/authorization";
import type { MatchContext } from "../types";
import { modelText } from "../verify";

function publishedImage(avatar: ImageRef | undefined, eventId: string) {
  const src = avatar?.src;
  if (!src || !Uuid.safeParse(eventId).success) return;
  const account = /^\/api\/avatars\/([\w-]+)\?v=\d+$/u.exec(src);
  const media = /^\/api\/profiles\/([\w-]+)\/media\/([\da-f-]+)(?:\?event_id=([\da-f-]+))?$/u.exec(
    src,
  );
  const handle = Handle.safeParse(account?.[1] ?? media?.[1]);
  if (!handle.success || (media?.[3] && media[3] !== eventId)) return;
  if (
    media &&
    (!Uuid.safeParse(media[2]).success || (avatar.mediaId && avatar.mediaId !== media[2]))
  )
    return;
  return {
    handle: handle.data,
    avatar: { src, alt: "", ...(media ? { mediaId: media[2] } : {}) },
  };
}

// 简卡沿用原有 page.owner.avatar 路径，绝不携带整页事实或栏目属性。
export function photoForBrief(
  name: string,
  eventId: string,
  publishedNo: number | undefined,
  avatar?: ImageRef,
): Pick<PersonBrief, "page" | "handle"> {
  if (!publishedNo || !Number.isSafeInteger(publishedNo) || publishedNo < 1) return {};
  const image = publishedImage(avatar, eventId);
  if (!image) return {};
  const page: ProfileData = {
    schemaVersion: 2,
    scope: "event:" + eventId,
    owner: { displayName: name, ...image },
    layout: {
      template: "manual",
      theme: { name: "default", accent: "#5b3df5", cover: "grid" },
      blocks: [],
    },
    facts: [],
    meta: { view: "event", publishedNo },
  };
  return { page, handle: image.handle };
}

// 简卡还会作为工具结果返回模型，不能把人能看的全部简介当成可引用内容。
function approvedIntro(profile: ProfileCandidate | undefined, context: MatchContext) {
  if (!profile) return "";
  const { quotable } = authorized(profile);
  const cover = quotable.find((f) => f.block === "cover");
  // 标签本身常被放在“关于我”的身份栏，不能再当成一句话介绍重复印在简卡上。
  const tagged = new Set(profile.cite.filter((f) => f.tags?.length).map((f) => f.id));
  const identity = quotable.find(
    (f) => f.block === "about" && !tagged.has(f.id) && ["identity", "now"].includes(f.role),
  );
  const line = matchCardText((cover ?? identity)?.text);
  return line.length <= 120 && modelText(line, context) === line ? line : "";
}

// 标签来自同一条已核准的关于我原文，不能把排序专用事实或本场需要当作标签。
export function approvedFields(profile: ProfileCandidate | undefined, context: MatchContext) {
  const tagline = approvedIntro(profile, context);
  const tags = new Set<string>();
  if (profile) {
    const allowed = new Set(authorized(profile).quotable.map((fact) => fact.id));
    for (const fact of profile.cite) {
      if (
        !allowed.has(fact.id) ||
        fact.block !== "about" ||
        modelText(fact.text, context) !== fact.text
      )
        continue;
      for (const tag of fact.tags ?? []) {
        if (tag.length <= 20 && fact.text.includes(tag) && safeText(tag)) tags.add(tag);
      }
    }
  }
  return { tagline, tags: [...tags].slice(0, 3) };
}

// 详情抽屉可读的页面与模型可复述的资料是两份授权。工具回查时也要重新核对。
export function approvedDetail(
  detail: PersonDetail,
  profile: ProfileCandidate | undefined,
  context: MatchContext,
) {
  const permitted = new Map(
    (profile ? authorized(profile).quotable : []).map((fact) => [fact.id, fact]),
  );
  const allowed = (text: string) => safeText(text) && modelText(text, context) === text;
  const brief = { ...detail.brief, ...approvedFields(profile, context) };
  const facts = detail.facts.filter((fact) => {
    if (!allowed(fact.text)) return false;
    if (fact.block === "本场项目" && fact.role === "evidence" && fact.id.startsWith("p_"))
      return true;
    const source = permitted.get(fact.id);
    return source?.text === fact.text && source.role === fact.role && source.block === fact.block;
  });
  const coverage = detail.coverage?.filter(
    (item) => allowed(item.text) && (!item.quote || allowed(item.quote)),
  );
  return { ...detail, brief, facts, ...(coverage ? { coverage } : {}) };
}
