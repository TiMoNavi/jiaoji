import type { Db } from "@jiaoji/db";
import { ImageRef, type ProfileData, type ProfileFact, type Viewer } from "@jiaoji/schema";
import { isPortrait, profileForReader } from "@jiaoji/policy";
import { and, eq } from "drizzle-orm";
import { facts } from "../db";
import { containsContact } from "../model";

export async function hasCustomAvatar(db: Pick<Db, "select">, userId: string) {
  // 独立头像撤掉后也不回退到旧账号图片。
  const rows = await db
    .select({ id: facts.id })
    .from(facts)
    .where(and(eq(facts.userId, userId), eq(facts.role, "none"), eq(facts.blockType, "gallery")))
    .limit(1);
  return rows.length > 0;
}

export function changedImage(before: unknown, current: unknown) {
  const oldImage = ImageRef.safeParse((before as { image?: unknown })?.image);
  const newImage = ImageRef.safeParse((current as { image?: unknown })?.image);
  return oldImage.success && (!newImage.success || oldImage.data.mediaId !== newImage.data.mediaId);
}

export function releasedData(block: string, before: unknown, current: unknown) {
  if (!changedImage(before, current)) return before;
  if (block === "gallery") return null;
  const data = { ...(before as Record<string, unknown>) };
  delete data.image;
  return data;
}

function photoFact(fact: ProfileFact, base: string | undefined, suffix: string): ProfileFact[] {
  if (containsContact(fact.text) || containsContact(fact.data)) return [];
  const data = { ...fact.data };
  // 图片地址只由服务端生成；旧版的外部地址不是授权。
  delete data.preview;
  delete data.photo;
  delete data.avatar;
  delete data.portrait;
  delete data.src;
  delete data.mediaId;
  const parsed = ImageRef.safeParse(data.image);
  const image = parsed.success ? parsed.data : null;
  const approved =
    base &&
    image?.mediaId &&
    ["gallery", "experience", "projects", "featured"].includes(fact.block);
  if (approved && image?.mediaId) {
    data.image = { ...image, src: base + image.mediaId + suffix };
  } else if (fact.block === "gallery") return [];
  else delete data.image;
  return [{ ...fact, data }];
}

function safeBlocks(profile: ProfileData, facts: ProfileFact[]) {
  const ids = new Set(facts.map((f) => f.id));
  return profile.layout.blocks.map((node) => {
    const props = { ...node.props };
    for (const key of ["image", "avatar", "portrait", "photo", "mediaId", "src"]) delete props[key];
    const factIds = node.factIds.filter((id) => ids.has(id));
    const title = containsContact(node.title) ? undefined : node.title;
    const subtitle = containsContact(node.subtitle) ? undefined : node.subtitle;
    return { ...node, title, subtitle, factIds, props: containsContact(props) ? {} : props };
  });
}

export function projectPage(
  profile: ProfileData,
  viewer: Viewer,
  withoutContact = false,
  ownerPreview = false,
) {
  const path = profile.owner.handle
    ? "/api/profiles/" + profile.owner.handle + "/media/"
    : undefined;
  const ownPath = viewer.kind === "owner" || ownerPreview;
  const base = ownPath ? "/api/me/profile/media/" : path;
  const suffix = !ownPath && viewer.eventId ? "?event_id=" + viewer.eventId : "";
  const facts = profile.facts.flatMap((f) => {
    const item = { ...f };
    if (viewer.kind !== "owner" && viewer.kind !== "event") delete item.cardSummary;
    return photoFact(item, base, suffix);
  });
  const blocks = safeBlocks(profile, facts);
  const owner =
    profile.facts.some(isPortrait) || profile.owner.avatar?.mediaId
      ? { ...profile.owner, avatar: undefined }
      : profile.owner;
  return profileForReader(
    { ...profile, owner, facts, layout: { ...profile.layout, blocks } },
    viewer,
    { sharedEvent: Boolean(viewer.eventId) },
    withoutContact,
  );
}
