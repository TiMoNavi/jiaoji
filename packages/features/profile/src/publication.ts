import type { ProfileData as ProfileDocument, ProfileFact } from "@jiaoji/schema";
import { fetchVisitorPage, visitorFallback } from "@jiaoji/api-client";
import type { ProfileData } from "./profile-data";
import { visitorData } from "./public-data";

type Visitor = NonNullable<ReturnType<typeof visitorData>>;
const nonempty = (value: unknown): value is string =>
  typeof value === "string" && Boolean(value.trim());
function interests(facts: ProfileFact[]) {
  return facts
    .filter((f) => f.block === "interests")
    .map((f) => f.data.title)
    .filter(nonempty);
}
function card(profile: Visitor) {
  const { owner, facts } = profile;
  const headline = facts.find((fact) => fact.block === "cover")?.data.headline;
  const tags = facts.flatMap(({ block, data }) =>
    block === "about" && data.kind === "tags" && Array.isArray(data.tags)
      ? data.tags.filter(nonempty)
      : [],
  );
  const offers = facts
    .filter((f) => f.block === "offers")
    .map((f) => f.data.title)
    .filter(nonempty);
  const role = nonempty(headline) ? headline : "";
  const opening =
    role || offers[0] || interests(facts)[0] || tags[0] || owner.displayName + "的个人主页";
  const data: ProfileData = {
    id: "me",
    name: owner.displayName,
    avatar: owner.avatar?.src ?? visitorFallback,
    role,
    tags,
    offers,
    opening,
  };
  return { data, path: "/p/" + owner.handle };
}

/** 可直接预览原有的访客简卡。实际分享和导出还须通过发布版本核对。 */
export function publicShareCard(input: ProfileDocument | null) {
  const profile = visitorData(input);
  return profile ? card(profile) : null;
}

export function publicationFor(input: unknown) {
  const profile = visitorData(input);
  if (!profile?.meta.publishedNo || !profile.meta.updatedAt) return null;
  return { ...card(profile), profile };
}

export type Publication = NonNullable<ReturnType<typeof publicationFor>>;

// 收紧某项可见性不一定增加发布号。用最新公开数据逐项比对，不能直接使用发布时缓存的副本。
export async function confirmPublication(initial: Publication) {
  const raw = await fetchVisitorPage(initial.profile.owner.handle);
  const current = publicationFor(raw);
  if (!current || JSON.stringify(current.profile) !== JSON.stringify(initial.profile)) return null;
  return current;
}
