/**
 * 找人的真实成员数据：经 identity、event、profile 的接口读本场成员**已发布**的画像，经过 `policy` 判定后交给推荐。
 *
 * 规则（CLAUDE.md、08、09）：
 * - 读者必须是本场的有效成员，对方也是；不同场、已退出、被移除的人读不到；
 * - 只用发布时冻结的事实修订（草稿里没发布的内容不进推荐），撤回立即生效；
 * - 事实要同时满足：读者能看到（受众）、允许 AI 引用（match_cite）、对方没有关闭“允许用于推荐”；
 *   14–17 周岁只在本场内被推荐（D5）；
 * - 联系方式不在 facts 里（联系方式面板单独存放），这里也不读 contact_* 表，
 *   并且丢掉 contact 积木的事实，作为双保险。
 */
import { canCite, filterProfile, usableFor } from "@jiaoji/policy";
import type {
  AgeBand,
  ACTIVITY_INTERNAL,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
  InternalApi,
  PROFILE_INTERNAL,
  Viewer,
} from "@jiaoji/schema";
import { type PublishedFact } from "@jiaoji/server";
import type { MatchData, PersonProfile } from "./service";
import type { CardFact, MatchCard } from "./types";

export interface MatchSources {
  identity: Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards" | "matchConsented">;
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "activeMembers">;
  /** 项目和分组范围归活动板块服务 */
  activities: InternalApi<typeof ACTIVITY_INTERNAL>;
  profiles: InternalApi<typeof PROFILE_INTERNAL>;
}

interface Person {
  id: string;
  name: string;
  handle: string | null;
  ageBand: AgeBand;
  matchConsent: boolean;
  facts: PublishedFact[];
}

const asAgeBand = (value: string): AgeBand =>
  value === "under14" || value === "14to17" || value === "adult" ? value : "unknown";

async function activeMembers(
  signups: MatchSources["signups"],
  eventId: string,
  viewerId: string,
): Promise<string[] | null> {
  const { ids } = await signups.activeMembers({ event_id: eventId });
  return ids.includes(viewerId) ? ids : null;
}

/** 一批人已发布的画像事实（冻结修订），不做权限判断 */
async function loadPublished(
  { identity, profiles }: MatchSources,
  ids: string[],
): Promise<Map<string, Person>> {
  const out = new Map<string, Person>();
  if (ids.length === 0) return out;
  const people = (await identity.cards({ ids })).cards
    .filter((card) => card.status === "active")
    .map((card) => ({
      id: card.id,
      name: card.displayName,
      handle: card.handle,
      ageBand: card.ageBand,
    }));
  const granted = new Set((await identity.matchConsented({ ids })).ids);
  const published = new Map(
    (await profiles.publishedFacts({ ids })).people.map((p) => [p.user_id, p.facts]),
  );
  for (const person of people) {
    const items = published.get(person.id);
    if (!items) continue;
    out.set(person.id, {
      id: person.id,
      name: person.name,
      handle: person.handle,
      ageBand: asAgeBand(person.ageBand),
      matchConsent: granted.has(person.id),
      facts: items,
    });
  }
  return out;
}

/**
 * 本场项目看板上的项目，按人分好。它本来就对本场成员公开，不需要逐条授权；
 * 但只补给已经同意推荐、并且有可引用画像的人。写清几个人做的，免得把团队成果算成个人的。
 */
async function projectsOf(
  activities: MatchSources["activities"],
  eventId: string,
): Promise<Map<string, CardFact[]>> {
  const byPerson = new Map<string, CardFact[]>();
  for (const item of (await activities.projects({ event_id: eventId })).items) {
    const by = item.members.length > 1 ? `${item.members.length} 人一起做` : "一个人做";
    const fact: CardFact = {
      id: `p_${item.id}`,
      role: "evidence",
      block: "本场项目",
      text: `在本场活动提交的项目《${item.title}》（${by}）${item.summary ? `：${item.summary}` : ""}`,
    };
    for (const id of item.members) byPerson.set(id, [...(byPerson.get(id) ?? []), fact]);
  }
  return byPerson;
}

const withProjects = (card: MatchCard, projects: Map<string, CardFact[]>): MatchCard =>
  card.facts.length
    ? { ...card, facts: [...card.facts, ...(projects.get(card.userId) ?? [])] }
    : card;

/** 对读者可见、允许引用的事实，做成匹配卡 */
function cardFor(eventId: string, viewerId: string, person: Person): MatchCard {
  const viewer: Viewer = { kind: "event", userId: viewerId, eventId };
  const view = { ownerAgeBand: person.ageBand, sharedEvent: true };
  const use = { matchConsent: person.matchConsent, eventId, ownerAgeBand: person.ageBand };
  return {
    userId: person.id,
    eventId,
    facts: person.facts
      .filter((f) => canCite(viewer, view, f.policy, use))
      .map(({ id, role, block, text }) => ({ id, role, block, text })),
  };
}

function profileOf(person: Person, card: MatchCard): PersonProfile {
  const cover = person.facts.find(
    (f) => f.block === "cover" && card.facts.some((c) => c.id === f.id),
  );
  const tags = person.facts.flatMap((f) => {
    const data = f.data as { kind?: string; tags?: unknown } | null;
    return card.facts.some((c) => c.id === f.id) &&
      data?.kind === "tags" &&
      Array.isArray(data.tags)
      ? data.tags.filter((t): t is string => typeof t === "string")
      : [];
  });
  return {
    id: person.id,
    name: person.name,
    ...(person.handle ? { handle: person.handle } : {}),
    ...(cover ? { tagline: cover.text.slice(0, 80) } : {}),
    ...(tags.length ? { tags: tags.slice(0, 6) } : {}),
  };
}

function readOwnCard(deps: MatchSources): MatchData["ownCard"] {
  return async (eventId, viewerId) => {
    if (!(await activeMembers(deps.signups, eventId, viewerId))) return null;
    const person = (await loadPublished(deps, [viewerId])).get(viewerId);
    if (!person) return null;
    const use = { matchConsent: person.matchConsent, eventId, ownerAgeBand: person.ageBand };
    const mine = person.facts
      .filter((f) => usableFor("match_rank", f.policy, use))
      .map(({ id, role, block, text }) => ({ id, role, block, text }));
    return mine.length > 0
      ? withProjects(
          { userId: viewerId, eventId, facts: mine },
          await projectsOf(deps.activities, eventId),
        )
      : null;
  };
}
function memberCards(deps: MatchSources): Pick<MatchData, "members" | "card" | "ownCard" | "pool"> {
  return {
    async members(eventId, viewerId) {
      const ids = await activeMembers(deps.signups, eventId, viewerId);
      if (!ids) return [];
      const others = ids.filter((id) => id !== viewerId);
      const [people, projects] = await Promise.all([
        loadPublished(deps, others),
        projectsOf(deps.activities, eventId),
      ]);
      return [...people.values()]
        .map((p) => withProjects(cardFor(eventId, viewerId, p), projects))
        .filter((card) => card.facts.length > 0);
    },
    async card(eventId, viewerId, userId) {
      const ids = await activeMembers(deps.signups, eventId, viewerId);
      if (!ids?.includes(userId)) return null;
      const person = (await loadPublished(deps, [userId])).get(userId);
      if (!person) return null;
      const card = cardFor(eventId, viewerId, person);
      return card.facts.length > 0
        ? withProjects(card, await projectsOf(deps.activities, eventId))
        : null;
    },
    ownCard: readOwnCard(deps),
    pool: async (eventId, scope) => (await deps.activities.pool({ event_id: eventId, scope })).ids,
  };
}
function memberProfile(deps: MatchSources): MatchData["profile"] {
  return async (eventId, viewerId, userId, view = "full") => {
    const ids = await activeMembers(deps.signups, eventId, viewerId);
    if (!ids?.includes(userId)) return null;
    const person = (await loadPublished(deps, [userId])).get(userId);
    if (!person?.matchConsent) return null;
    const card = cardFor(eventId, viewerId, person);
    if (!card.facts.length) return null;
    const profile = profileOf(person, card);
    if (view === "none") return profile;
    const published = (await deps.profiles.publishedPage({ user_id: userId })).page;
    if (!published) return null;
    // 用户可见的发布页与模型可引用的匹配事实分别授权。
    const page = filterProfile(
      published,
      { kind: "event", userId: viewerId, eventId },
      { ownerAgeBand: person.ageBand, sharedEvent: true },
    );
    const blocks = page.layout.blocks.filter(
      (b) => b.type !== "contact" && (view === "full" || b.type === "about" || b.type === "cover"),
    );
    const visibleIds = new Set(blocks.flatMap((b) => b.factIds));
    return {
      ...profile,
      page: {
        ...page,
        layout: { ...page.layout, blocks },
        facts: page.facts.filter((f) => visibleIds.has(f.id)),
      },
    };
  };
}
export function createMatchData(sources: MatchSources): MatchData {
  const { identity, signups, activities, profiles } = sources;
  const deps = { identity, signups, activities, profiles };
  return { ...memberCards(deps), profile: memberProfile(deps) };
}
