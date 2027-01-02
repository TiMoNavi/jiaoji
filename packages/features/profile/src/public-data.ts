import {
  getBlock,
  ImageRef,
  parseFactData,
  ProfileData,
  type LayoutNode,
  type ProfileFact,
} from "@jiaoji/schema";
import { visitorPhoto } from "@jiaoji/api-client";

function hasContact(value: unknown): boolean {
  if (typeof value === "string")
    return /[\w.%+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d(?:[ -]?\d){8}(?!\d)|(?:微信(?:号)?|wechat|weixin|vx|v信|qq)[:：\s]+[\w-]{3,}|\[(?:CONTACT_[A-Z_]+|手机号|邮箱|微信号)\d*\]/iu.test(
      value.normalize("NFKC"),
    );
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(
    ([key, item]) => !["mediaId", "src"].includes(key) && hasContact(item),
  );
}

function imageFor(handle: string, input: unknown, avatar = false, draft = false) {
  const parsed = ImageRef.safeParse(input).data;
  if (!parsed?.src || hasContact(parsed.alt)) return;
  if (draft && parsed.mediaId && parsed.src === "/api/me/profile/media/" + parsed.mediaId)
    return parsed;
  const allowed = visitorPhoto(parsed.src);
  if (!allowed || allowed.handle !== handle || allowed.mediaId !== parsed.mediaId) return;
  if (avatar || allowed.mediaId) return parsed;
}

function projectedFact(handle: string, fact: ProfileFact, draft: boolean) {
  if (
    fact.audience !== "public" ||
    fact.status !== "confirmed" ||
    fact.eventId !== null ||
    fact.role === "seek" ||
    (fact.block === "gallery" && fact.role === "none")
  )
    return;
  const parsed = parseFactData(fact.block, fact.data);
  if (!parsed.success) return;
  const data = parsed.data;
  for (const key of ["preview", "photo", "avatar", "portrait", "src", "mediaId"]) delete data[key];
  const image = imageFor(handle, data.image, false, draft);
  if (image) data.image = image;
  else if (fact.block === "gallery") return;
  else delete data.image;
  if (hasContact(data) || hasContact(fact.text)) return;
  return { ...fact, data, source: { kind: "withheld" as const } };
}

function visibleNode(block: LayoutNode, factIds: string[]) {
  const definition = getBlock(block.type);
  if (!definition || (!factIds.length && definition.cardinality !== "none")) return;
  const props = definition.props.parse(block.props) as Record<string, unknown>;
  for (const key of ["image", "avatar", "portrait", "photo", "mediaId", "src"]) delete props[key];
  const title = hasContact(block.title) ? undefined : block.title;
  const subtitle = hasContact(block.subtitle) ? undefined : block.subtitle;
  return { ...block, title, subtitle, factIds, props: hasContact(props) ? {} : props };
}

// 沿显示顺序取同一份访客版。绝不把模型来源、联系面板、本场需要或隐藏栏目传给公开页面。
function visibleContent(profile: ProfileData, handle: string, draft = false) {
  const available = new Map(profile.facts.map((fact) => [fact.id, fact]));
  const selected = new Map<string, ProfileFact>();
  const blocks: LayoutNode[] = [];
  for (const node of profile.layout.blocks) {
    if (
      node.hidden ||
      node.type === "contact" ||
      node.type === "seeking" ||
      getBlock(node.type)?.eventScoped
    )
      continue;
    const ids: string[] = [];
    for (const id of node.factIds) {
      const fact = available.get(id);
      if (!fact || fact.block !== node.type) continue;
      const visible = projectedFact(handle, fact, draft);
      if (!visible) continue;
      selected.set(id, visible);
      ids.push(id);
    }
    const block = visibleNode(node, ids);
    if (block) blocks.push(block);
  }
  const facts = [...selected.values()];
  for (const { data } of facts) {
    if (Array.isArray(data.backedBy))
      data.backedBy = data.backedBy.filter((id) => selected.has(id));
  }
  return { facts, layout: { ...profile.layout, blocks } };
}

// 发布前只能在本人界面核对草稿。保留草稿版本，避免被误用作已发布的分享源。
export function draftShareData(input: unknown): ProfileData | null {
  const profile = ProfileData.safeParse(input).data;
  if (
    !profile ||
    profile.meta.view !== "anyone" ||
    profile.scope !== "global" ||
    hasContact(profile.owner.displayName)
  )
    return null;
  const { handle, displayName, avatar } = profile.owner;
  return {
    ...profile,
    owner: { handle, displayName, avatar: imageFor(handle ?? "", avatar, true, true) },
    ...visibleContent(profile, handle ?? "", true),
  };
}

export function visitorData(input: unknown) {
  const profile = ProfileData.safeParse(input).data;
  const handle = profile?.owner.handle;
  if (
    !profile ||
    !handle ||
    profile.meta.view !== "anyone" ||
    profile.meta.draftVersion !== undefined ||
    profile.scope !== "global" ||
    hasContact(profile.owner.displayName)
  )
    return null;
  const { publishedNo, updatedAt } = profile.meta;
  const owner = {
    handle,
    displayName: profile.owner.displayName,
    avatar: imageFor(handle, profile.owner.avatar, true),
  };
  return {
    ...profile,
    owner,
    ...visibleContent(profile, handle),
    meta: { view: "anyone" as const, publishedNo, updatedAt },
  };
}
