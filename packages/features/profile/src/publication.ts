import type { MyHome, ProfileData as ProfileDocument, ProfileFact } from "@jiaoji/schema";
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

export function homeRelease(home: MyHome, page?: ProfileDocument) {
  const { handle, profile_published_at: updatedAt, public_page: enabled } = home;
  if (!enabled || !handle || !updatedAt || home.share_path !== "/p/" + handle) return null;
  if (
    page &&
    (page.meta.view !== "owner" ||
      page.meta.draftVersion !== undefined ||
      page.owner.handle !== handle ||
      !page.meta.publishedNo ||
      page.meta.updatedAt !== updatedAt)
  )
    return null;
  return { handle, updatedAt, publishedNo: page?.meta.publishedNo };
}

export type ShareSource = Publication | NonNullable<ReturnType<typeof homeRelease>>;

// 收紧某项可见性不一定增加发布号。用最新公开数据逐项比对，不能直接使用发布时缓存的副本。
export async function confirmPublication(initial: ShareSource) {
  const handle = "profile" in initial ? initial.profile.owner.handle : initial.handle;
  const raw = await fetchVisitorPage(handle);
  const current = publicationFor(raw);
  if (!current || current.profile.owner.handle !== handle) return null;
  if ("profile" in initial)
    return JSON.stringify(current.profile) === JSON.stringify(initial.profile) ? current : null;
  const { updatedAt, publishedNo } = current.profile.meta;
  if (
    updatedAt !== initial.updatedAt ||
    (initial.publishedNo && publishedNo !== initial.publishedNo)
  )
    return null;
  return current;
}
