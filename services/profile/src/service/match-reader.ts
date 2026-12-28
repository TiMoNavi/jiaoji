import type { Db } from "@jiaoji/db";
import { canCite, usableFor } from "@jiaoji/policy";
import { AppError, type PublishedFact } from "@jiaoji/server";
import type {
  IDENTITY_INTERNAL,
  SIGNUP_INTERNAL,
  PROFILE_INTERNAL,
  InternalApi,
  ProfileData,
  ProfileCandidate,
  ProfileMatchEvidence,
} from "@jiaoji/schema";
import { ConsentRevision, ResourceKind } from "@jiaoji/schema";
import { releasedPeople } from "./evidence-reader";
import { publicationVersions, publicationStatus } from "./publication-status";
import { projectPage } from "./photo-view";

export type MatchAccess = {
  identity?: Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards" | "matchConsented">;
  signups?: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "activeMembers"> &
    Partial<Pick<InternalApi<typeof SIGNUP_INTERNAL>, "standing">>;
  page: (id: string) => Promise<ProfileData | null>;
};

type Internal = InternalApi<typeof PROFILE_INTERNAL>;
type Query = Parameters<Internal["matchEvidence"]>[0];
type Request = Parameters<Internal["matchPage"]>[0];

function factsForReader(facts: PublishedFact[], query: Query) {
  const rank: ProfileCandidate["rank"] = [];
  const cite: ProfileCandidate["cite"] = [];
  const eventId = query.event_id;
  const viewer = { kind: "event" as const, eventId, userId: query.viewer_id };
  const use = { eventId, matchConsent: true };
  for (const fact of facts) {
    const { id, role, block, text } = fact;
    if (role === "seek" || block === "contact" || block === "seeking") continue;
    const category = ResourceKind.safeParse((fact.data as { category?: unknown })?.category);
    const item = {
      id,
      role,
      block,
      text,
      ...(role === "offer" && category.success ? { category: category.data } : {}),
    };
    if (usableFor("match_rank", fact.policy, use)) rank.push(item);
    if (!canCite(viewer, { sharedEvent: true }, fact.policy, use)) continue;
    const data = fact.data as { kind?: string; tags?: string[] };
    const tags = data.kind === "tags" && Array.isArray(data.tags) ? data.tags : undefined;
    cite.push(tags ? { ...item, tags } : item);
  }
  return { rank, cite };
}

async function allowed(db: Db, access: MatchAccess, query: Query) {
  const { identity, signups } = access;
  if (!identity || !signups) throw new AppError("unavailable", "暂时无法核对画像授权，请稍后重试");
  const viewer = query.viewer_id;
  const members = new Set((await signups.activeMembers({ event_id: query.event_id })).ids);
  if (!members.has(viewer) || !(await publicationStatus(db, viewer))?.pubNo) return null;
  const requested = new Set(query.ids);
  const ids = [...new Set([viewer, ...[...requested].filter((id) => members.has(id))])];
  const { cards } = await identity.cards({ ids });
  const active = new Set(cards.filter((card) => card.status === "active").map((card) => card.id));
  if (!active.has(viewer)) return null;
  const eligible = ids.filter((id) => active.has(id));
  const { ids: agreed, revisions } = await identity.matchConsented({ ids: eligible });
  const consent = new Set(
    agreed.filter(
      (id) => revisions === undefined || ConsentRevision.safeParse(revisions[id]).success,
    ),
  );
  return {
    ids: eligible.filter((id) => consent.has(id) && requested.has(id)),
    viewerConsent: consent.has(viewer),
    revisions,
  };
}

function locked(): ProfileMatchEvidence {
  return { viewer_published: false, viewer_consented: false, people: [] };
}

async function evidence(db: Db, access: MatchAccess, input: Query): Promise<ProfileMatchEvidence> {
  const query = {
    event_id: input.event_id.toLowerCase(),
    viewer_id: input.viewer_id.toLowerCase(),
    ids: input.ids.map((id) => id.toLowerCase()),
  };
  const eligible = await allowed(db, access, query);
  if (!eligible) return locked();
  const result = await releasedPeople(db, eligible.ids);
  const versions = await publicationVersions(db, [query.viewer_id, ...eligible.ids]);
  const current = new Map(versions.map((row) => [row.userId, row]));
  const viewer = current.get(query.viewer_id);
  if (!viewer) return locked();
  const people: ProfileCandidate[] = [];
  for (const user_id of eligible.ids) {
    const record = result.get(user_id);
    const head = current.get(user_id);
    if (!record || head?.pubNo !== record.pubNo || head.draftRev !== record.draftRev) continue;
    const { rank, cite } = factsForReader(record.facts, query);
    if (!cite.length && user_id !== query.viewer_id) continue;
    const consent_revision = eligible.revisions?.[user_id];
    people.push({
      user_id,
      ...(cite.length && record.displayName ? { display_name: record.displayName } : {}),
      pub_no: record.pubNo,
      ...(consent_revision ? { consent_revision } : {}),
      rank,
      cite,
    });
  }
  return {
    viewer_published: true,
    viewer_pub_no: viewer.pubNo,
    viewer_consented: eligible.viewerConsent,
    people,
  };
}

async function detail(db: Db, access: MatchAccess, input: Request) {
  const { event_id, viewer_id, user_id, pub_no } = input;
  const authorized = async () => {
    const result = await evidence(db, access, { event_id, viewer_id, ids: [user_id] });
    const person = result.people.find(
      (item) =>
        item.user_id === user_id.toLowerCase() && item.pub_no === pub_no && item.cite.length > 0,
    );
    if (person) return { consent: person.consent_revision, viewer: result.viewer_pub_no };
  };
  const initial = await authorized();
  if (!initial) return { page: null };
  const before = await publicationStatus(db, user_id);
  if (before?.pubNo !== pub_no) return { page: null };
  const page = await access.page(user_id);
  if (!page || page.meta.publishedNo !== pub_no) return { page: null };
  const latest = await authorized();
  if (!latest || initial.consent !== latest.consent || initial.viewer !== latest.viewer)
    return { page: null };
  const after = await publicationStatus(db, user_id);
  if (after?.pubNo !== pub_no || after.draftRev !== before.draftRev) return { page: null };
  return { page: projectPage(page, { kind: "event", eventId: event_id.toLowerCase() }, true) };
}

export function matchReader(
  db: Db,
  access: MatchAccess,
): Pick<Internal, "matchEvidence" | "matchPage"> {
  return {
    matchEvidence: (input) => evidence(db, access, input),
    matchPage: (input) => detail(db, access, input),
  };
}
