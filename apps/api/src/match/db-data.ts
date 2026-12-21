/**
 * 找人的真实成员数据：从 Postgres 读本场成员**已发布**的画像，经过 `policy` 判定后交给推荐。
 *
 * 规则（CLAUDE.md、08、09）：
 * - 读者必须是本场的有效成员，对方也是；不同场、已退出、被移除的人读不到；
 * - 只用发布时冻结的事实修订（草稿里没发布的内容不进推荐），撤回立即生效；
 * - 事实要同时满足：读者能看到（受众）、允许 AI 引用（match_cite）、对方没有关闭“允许用于推荐”；
 *   14–17 周岁只在本场内被推荐（D5）；
 * - 联系方式不在 facts 里（联系方式面板单独存放），这里也不读 contact_* 表，
 *   并且丢掉 contact 积木的事实，作为双保险。
 */
import {
  consents,
  eventMembers,
  factRevisions,
  facts as factsTable,
  profileHeads,
  publications,
  users,
} from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import { canCite, filterProfile, usableFor } from "@jiaoji/policy";
import type { PolicyFact } from "@jiaoji/policy";
import { createProfileService } from "../profile/service";
import { AUDIENCE_RANK } from "@jiaoji/schema";
import type { AgeBand, Viewer } from "@jiaoji/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { MatchData, PersonProfile } from "./service";
import type { CardFact, MatchCard } from "./types";

interface PublishedFact extends CardFact {
  policy: PolicyFact;
  data: unknown;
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

export function createDbMatchData(db: Db): MatchData {
  const profiles = createProfileService(db);
  /** 本场的有效成员；读者自己不是有效成员时返回 null */
  async function activeMembers(eventId: string, viewerId: string): Promise<string[] | null> {
    const rows = await db
      .select({ userId: eventMembers.userId })
      .from(eventMembers)
      .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "active")));
    const ids = rows.map((r) => r.userId);
    return ids.includes(viewerId) ? ids : null;
  }

  /** 一批人已发布的画像事实（冻结修订），不做权限判断 */
  async function loadPublished(ids: string[]): Promise<Map<string, Person>> {
    const out = new Map<string, Person>();
    if (ids.length === 0) return out;
    const people = await db
      .select({
        id: users.id,
        name: users.displayName,
        handle: users.handle,
        ageBand: users.ageBand,
      })
      .from(users)
      .where(and(inArray(users.id, ids), eq(users.status, "active")));
    const granted = new Set(
      (
        await db
          .select({ userId: consents.userId })
          .from(consents)
          .where(
            and(
              inArray(consents.userId, ids),
              eq(consents.purpose, "match"),
              isNull(consents.revokedAt),
            ),
          )
      ).map((r) => r.userId),
    );
    const heads = await db
      .select()
      .from(profileHeads)
      .where(and(inArray(profileHeads.userId, ids), eq(profileHeads.scope, "global")));
    const pubNo = new Map(
      heads.flatMap((h) => (h.publishedPubNo ? [[h.userId, h.publishedPubNo] as const] : [])),
    );
    const pubs = pubNo.size
      ? await db
          .select({
            userId: publications.userId,
            pubNo: publications.pubNo,
            factRevs: publications.factRevs,
          })
          .from(publications)
          .where(
            and(inArray(publications.userId, [...pubNo.keys()]), eq(publications.scope, "global")),
          )
      : [];
    const currentPubs = pubs.filter((p) => pubNo.get(p.userId) === p.pubNo);
    const frozen = new Map(
      currentPubs.map((p) => [p.userId, p.factRevs as Record<string, number>] as const),
    );
    const factIds = [...new Set([...frozen.values()].flatMap((revs) => Object.keys(revs)))];
    const rows = factIds.length
      ? await db.select().from(factsTable).where(inArray(factsTable.id, factIds))
      : [];
    const revisions = factIds.length
      ? await db.select().from(factRevisions).where(inArray(factRevisions.factId, factIds))
      : [];
    const row = new Map(rows.map((r) => [r.id, r]));
    const revision = new Map(revisions.map((r) => [`${r.factId}#${r.rev}`, r]));

    for (const person of people) {
      const revs = frozen.get(person.id);
      if (!revs) continue;
      const items: PublishedFact[] = [];
      for (const [id, rev] of Object.entries(revs)) {
        const current = row.get(id);
        if (!current || current.userId !== person.id || current.status === "withdrawn") continue;
        if (current.blockType === "contact") continue;
        const snapshot = revision.get(`${id}#${rev}`);
        const revisionAudience = snapshot?.audience ?? current.audience;
        const audience =
          AUDIENCE_RANK[current.audience] > AUDIENCE_RANK[revisionAudience]
            ? current.audience
            : revisionAudience;
        items.push({
          id,
          role: current.role as CardFact["role"],
          block: current.blockType,
          text: snapshot?.text ?? current.text,
          data: snapshot?.data ?? current.data,
          policy: {
            audience,
            aiUse: (snapshot?.aiUse ?? current.aiUse) as PolicyFact["aiUse"],
            eventId: current.eventId,
            status: current.status as PolicyFact["status"],
          },
        });
      }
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

  return {
    async members(eventId, viewerId) {
      const ids = await activeMembers(eventId, viewerId);
      if (!ids) return [];
      const others = ids.filter((id) => id !== viewerId);
      const people = await loadPublished(others);
      return [...people.values()]
        .map((p) => cardFor(eventId, viewerId, p))
        .filter((card) => card.facts.length > 0);
    },
    async card(eventId, viewerId, userId) {
      const ids = await activeMembers(eventId, viewerId);
      if (!ids?.includes(userId)) return null;
      const person = (await loadPublished([userId])).get(userId);
      if (!person) return null;
      const card = cardFor(eventId, viewerId, person);
      return card.facts.length > 0 ? card : null;
    },
    async ownCard(eventId, viewerId) {
      if (!(await activeMembers(eventId, viewerId))) return null;
      const person = (await loadPublished([viewerId])).get(viewerId);
      if (!person) return null;
      const use = { matchConsent: person.matchConsent, eventId, ownerAgeBand: person.ageBand };
      const mine = person.facts
        .filter((f) => usableFor("match_rank", f.policy, use))
        .map(({ id, role, block, text }) => ({ id, role, block, text }));
      return mine.length > 0 ? { userId: viewerId, eventId, facts: mine } : null;
    },
    async profile(eventId, viewerId, userId, view = "full") {
      const ids = await activeMembers(eventId, viewerId);
      if (!ids?.includes(userId)) return null;
      const person = (await loadPublished([userId])).get(userId);
      if (!person?.matchConsent) return null;
      const card = cardFor(eventId, viewerId, person);
      if (!card.facts.length) return null;
      const profile = profileOf(person, card);
      if (view === "none") return profile;
      const published = await profiles.published(userId);
      if (!published) return null;
      // 用户可见的发布页与模型可引用的匹配事实分别授权。
      const page = filterProfile(
        published,
        { kind: "event", userId: viewerId, eventId },
        { ownerAgeBand: person.ageBand, sharedEvent: true },
      );
      const blocks = page.layout.blocks.filter(
        (b) =>
          b.type !== "contact" && (view === "full" || b.type === "about" || b.type === "cover"),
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
    },
  };
}
