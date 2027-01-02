import { api } from "@jiaoji/api-client";
import {
  getBlock,
  matchCardText,
  matchPersonCard,
  OwnNeeds,
  ProfileData,
  type ConfirmedSummary,
  type ProfileFact,
} from "@jiaoji/schema";
import { previewPath, readPreview } from "../cards/reader";
import { summaryPreview } from "../summary";

export type Tier = "brief" | "card" | "manual" | "share";
export type Target = {
  tier: Tier;
  eventId?: string;
  handle?: string;
  displayName: string;
  version: number;
  confirmed?: ConfirmedSummary[];
};

function allowed(fact: ProfileFact, eventId?: string) {
  if (fact.status !== "confirmed" || fact.role === "seek") return false;
  if (fact.eventId && fact.eventId !== eventId) return false;
  if (eventId) return ["public", "members", "event"].includes(fact.audience);
  return fact.audience === "public" && !getBlock(fact.block)?.eventScoped;
}

/** 预览的正文只认服务器按读者裁剪后的页面。不能从本人的未核对答案补空白。 */
function documentFor(profile: ProfileData, eventId?: string): ProfileData {
  const visible = profile.facts.filter((item) => allowed(item, eventId));
  const byId = new Map(visible.map((fact) => [fact.id, fact]));
  const blocks = profile.layout.blocks.flatMap((block) => {
    if (block.hidden || block.type === "contact" || block.type === "seeking") return [];
    const factIds = block.factIds.filter((id) => byId.get(id)?.block === block.type);
    if (!factIds.length && getBlock(block.type)?.cardinality !== "none") return [];
    return [{ ...block, factIds }];
  });
  const displayed = new Set(blocks.flatMap((block) => block.factIds));
  const facts = visible.filter((fact) => displayed.has(fact.id));
  return { ...profile, facts, layout: { ...profile.layout, blocks } };
}

export function memberNeeds(data: OwnNeeds, now = Date.now()) {
  if (!data.writable) return [];
  return data.items.flatMap((row) => {
    if (row.status !== "active" || row.visibility !== "members") return [];
    if (row.expires_at && Date.parse(row.expires_at) <= now) return [];
    return [row.text];
  });
}

function checkOwner(input: ProfileData, target: Target, eventId?: string) {
  const { owner, meta } = input;
  const view = eventId ? "event" : "anyone";
  if (
    meta.view !== view ||
    meta.draftVersion !== target.version ||
    owner.handle !== target.handle ||
    owner.displayName !== target.displayName ||
    (input.scope !== "global" && (!eventId || input.scope !== "event:" + eventId))
  )
    throw new Error("草稿或可见范围已变化，请返回核对最新内容。");
}

function briefTags(profile: ProfileData) {
  const tags = new Set<string>();
  for (const fact of profile.facts) {
    if (
      fact.block !== "about" ||
      fact.data.kind !== "tags" ||
      fact.role === "link" ||
      !fact.aiUse.includes("match_rank") ||
      !fact.aiUse.includes("match_cite") ||
      !Array.isArray(fact.data.tags)
    )
      continue;
    for (const raw of fact.data.tags) {
      const tag = matchCardText(raw);
      if (tag && tag.length <= 20 && fact.text.includes(tag)) tags.add(tag);
      if (tags.size === 3) return [...tags];
    }
  }
  return [...tags];
}

export function projectTier(target: Target, input: ProfileData, needs: string[] = []) {
  const { tier } = target;
  const eventId = tier === "share" ? undefined : target.eventId;
  const parsed = ProfileData.safeParse(input);
  if (!parsed.success) throw new Error("暂时无法核对资料，请重试。");
  checkOwner(parsed.data, target, eventId);
  const profile = documentFor(parsed.data, eventId);
  if (tier === "share") return { tier, profile } as const;
  const inputForCard =
    tier === "card" ? summaryPreview(profile, target.confirmed ?? [], eventId) : profile;
  const card = matchPersonCard(inputForCard, eventId && tier !== "brief" ? needs : []);
  if (tier === "manual") return { tier, profile, eventId, needs: card.needs } as const;
  const name = matchCardText(profile.owner.displayName) || "交集成员";
  if (tier === "card") return { tier, name, card } as const;
  const tags = briefTags(profile);
  return {
    tier,
    name,
    avatar: card.avatar,
    tagline: card.tagline,
    ...(tags.length ? { tags } : {}),
  } as const;
}

export type Preview = ReturnType<typeof projectTier>;

async function needsFor(eventId: string, signal: AbortSignal) {
  const path = "/match/events/" + encodeURIComponent(eventId) + "/needs";
  const data = OwnNeeds.safeParse(await api<unknown>(path, "GET", undefined, signal));
  if (!data.success) throw new Error("暂时无法核对本场需要，请重试。");
  return memberNeeds(data.data);
}

export async function readTier(target: Target, owner: AbortSignal) {
  const eventId = target.tier === "share" ? undefined : target.eventId;
  const path = previewPath(eventId ? "event" : "anyone", "draft", eventId);
  const signal = AbortSignal.any([owner, AbortSignal.timeout(15_000)]);
  const [profile, needs] = await Promise.all([
    readPreview(path, signal),
    eventId && target.tier !== "brief" ? needsFor(eventId, signal) : [],
  ]);
  signal.throwIfAborted();
  return projectTier(target, profile, needs);
}
