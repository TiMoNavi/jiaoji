/** 画像服务校验发布、推荐授权及事实用途。本服务再按本次入场与发布版本复核，绝不转发只允许排序的资料。 */
import { filterProfile, isProfileFact, profileForReader } from "@jiaoji/policy";
import {
  matchCardText,
  Uuid,
  type ACTIVITY_INTERNAL,
  type SIGNUP_INTERNAL,
  type IDENTITY_INTERNAL,
  type InternalApi,
  type PROFILE_INTERNAL,
  type ProfileCandidate,
  type ProfileData,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { redactForModel } from "./safety";
import type { MatchData, PersonProfile } from "./service";
import type { CardFact, MatchCard } from "./types";

export interface MatchSources {
  identity: Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards">;
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "roster">;
  activities: Pick<InternalApi<typeof ACTIVITY_INTERNAL>, "projects" | "pool">;
  profiles: Pick<InternalApi<typeof PROFILE_INTERNAL>, "matchEvidence" | "matchPage">;
}

interface Reader {
  event_id: string;
  viewer_id: string;
}

interface Person {
  publication: number;
  facts: ProfileCandidate["cite"];
}

interface Snapshot {
  admissions: Map<string, string>;
  people: Map<string, Person>;
}

async function admissionsOf({ signups }: MatchSources, event_id: string) {
  const { members } = await signups.roster({ event_id });
  const ids = new Map<string, string>();
  for (const member of members) {
    const admission = Uuid.safeParse(member.admission_id);
    if (admission.success) ids.set(member.id.toLowerCase(), admission.data.toLowerCase());
  }
  return ids;
}

function sharedFacts({ rank, cite }: ProfileCandidate) {
  const ranked = new Map(rank.map((item) => [item.id, item]));
  return cite.filter((item) => {
    const match = ranked.get(item.id);
    return (
      isProfileFact(item) &&
      item.role !== "link" &&
      item.block !== "links" &&
      Boolean(matchCardText(item.text)) &&
      match?.text === item.text &&
      match.block === item.block &&
      match.role === item.role
    );
  });
}

async function snapshot(
  deps: MatchSources,
  reader: Reader,
  requested?: string[],
): Promise<Snapshot | null> {
  const { event_id, viewer_id } = reader;
  const admissions = await admissionsOf(deps, event_id);
  if (!admissions.has(viewer_id)) return null;
  const ids = requested
    ? requested.filter((id) => admissions.has(id))
    : [...admissions.keys()].filter((id) => id !== viewer_id);
  if (!ids.length) return null;
  const people = await authorized(deps, reader, ids);
  return people ? { admissions, people } : null;
}

async function authorized(deps: MatchSources, reader: Reader, ids: string[]) {
  const { viewer_id } = reader;
  const people = new Map<string, Person>();
  for (let start = 0; start < ids.length; start += 5000) {
    const batch = ids.slice(start, start + 5000);
    const allowed = new Set(batch);
    const evidence = await deps.profiles.matchEvidence({ ...reader, ids: batch });
    if (evidence.viewer_published !== true) return null;
    for (const person of evidence.people) {
      const id = person.user_id;
      if (!allowed.has(id) || (id === viewer_id && evidence.viewer_consented !== true)) continue;
      const facts = sharedFacts(person);
      if (facts.length) people.set(id, { publication: person.pub_no, facts });
    }
  }

  return people;
}

function unchanged(before: Snapshot, after: Snapshot, id: string) {
  const original = before.people.get(id);
  const current = after.people.get(id);
  if (!original || !current || before.admissions.get(id) !== after.admissions.get(id)) return null;
  return current.publication === original.publication ? current : null;
}

async function recheck(deps: MatchSources, reader: Reader, before: Snapshot) {
  const ids = before.people.size ? [...before.people.keys()] : [reader.viewer_id];
  const people = await authorized(deps, reader, ids);
  if (!people) return null;
  // 末次读取留给报名服务，防止取证据或整页期间有人退出又重入。
  const admissions = await admissionsOf(deps, reader.event_id);
  return before.admissions.get(reader.viewer_id) === admissions.get(reader.viewer_id)
    ? { admissions, people }
    : null;
}

// 收紧任一事实权限时发布号可以不变，不能把此前取到的整页原样返回。
function stillVisible(previous: Person, current: Person) {
  const byId = new Map(current.facts.map((fact) => [fact.id, fact]));
  return previous.facts.every((item) => {
    const now = byId.get(item.id);
    return now?.text === item.text && now.role === item.role && now.block === item.block;
  });
}

export interface ProjectFact {
  id: string;
  role: "evidence";
  block: "本场项目";
  text: string;
  project: { title: string; by: string; summary: string };
}

export function cardFacts(facts: readonly CardFact[]): CardFact[] {
  return facts.map(({ id, role, block, text }) => ({ id, role, block, text }));
}

// 看板只给仍在场的署名人。单人可能是队友退场或队伍被撤下，不能据此声称独立完成。
function attribution(team: string | null, members: number) {
  if (members > 1) return `（${members} 人一起做）`;
  return team === null ? "" : "（团队作品）";
}

/** 只给有发布和引用授权的成员补充本场看板项目，不把队名和成员编号交给模型。 */
export async function projectsOf(
  projects: MatchSources["activities"]["projects"],
  eventId: string,
): Promise<Map<string, ProjectFact[]>> {
  const byPerson = new Map<string, ProjectFact[]>();
  const { items } = await checked(() => projects({ event_id: eventId }));
  for (const item of items) {
    const members = new Set(item.members.map((id) => id.toLowerCase()));
    const by = attribution(item.team_name, members.size);
    const title = redactForModel(item.title);
    const summary = redactForModel(item.summary);
    const fact: ProjectFact = {
      id: `p_${item.id}`,
      role: "evidence",
      block: "本场项目",
      text: `在本场活动提交的项目《${title}》${by}${summary ? `：${summary}` : ""}`,
      project: { title, by, summary },
    };
    for (const id of members) byPerson.set(id, [...(byPerson.get(id) ?? []), fact]);
  }
  return byPerson;
}

async function cardsFor(deps: MatchSources, reader: Reader, target?: string): Promise<MatchCard[]> {
  const { event_id: eventId, viewer_id: viewer } = reader;
  const before = await snapshot(deps, reader, target === undefined ? undefined : [target]);
  if (!before) return [];
  // 关闭被推荐仍能主动找人；空卡表明有发布版，不能改用自我介绍绕过限制。
  const empty = target === viewer ? [{ eventId, userId: viewer, facts: [] }] : [];
  if (!before.people.size && target !== viewer) return [];
  const projects = before.people.size
    ? await projectsOf(deps.activities.projects, eventId)
    : new Map<string, ProjectFact[]>();
  const after = await recheck(deps, reader, before);
  if (!after) return [];
  const cards: MatchCard[] = [];
  for (const userId of before.people.keys()) {
    const person = unchanged(before, after, userId);
    if (!person) continue;
    const facts = cardFacts([...person.facts, ...(projects.get(userId) ?? [])]);
    cards.push({ eventId, userId, facts });
  }
  return cards.length ? cards : empty;
}

function summary(
  user: { id: string; displayName: string; handle: string | null },
  person: Person,
): PersonProfile {
  const cover =
    person.facts.find((f) => f.block === "cover") ??
    person.facts.find((f) => f.block === "about" && ["identity", "now"].includes(f.role));
  const tags = person.facts
    .flatMap((f) => f.tags ?? [])
    .map(matchCardText)
    .filter(Boolean);
  return {
    id: user.id,
    name: matchCardText(user.displayName) || "本场成员",
    ...(user.handle ? { handle: user.handle } : {}),
    ...(cover && cover.text.length <= 120 ? { tagline: matchCardText(cover.text) } : {}),
    ...(tags.length ? { tags: tags.slice(0, 6) } : {}),
  };
}

export function publishedForEvent(page: ProfileData | null, eventId: string, publication: number) {
  return Boolean(
    page &&
    page.meta.view === "event" &&
    page.meta.publishedNo === publication &&
    page.meta.draftVersion === undefined &&
    (page.scope === "global" || page.scope === "event:" + eventId),
  );
}

export function visiblePage(page: ProfileData, reader: Reader, full: boolean) {
  const viewer = { kind: "event" as const, eventId: reader.event_id, userId: reader.viewer_id };
  const scope = { sharedEvent: true };
  // 整页按人的阅读范围裁剪，不能把卡片的模型授权当成主页可见范围。
  const blocks = page.layout.blocks.filter((b) => full || b.type === "about" || b.type === "cover");
  const safe = profileForReader(
    { ...page, layout: { ...page.layout, blocks } },
    viewer,
    scope,
    true,
  );
  const filtered = filterProfile(safe, viewer, scope);
  const displayName = matchCardText(filtered.owner.displayName) || "本场成员";
  return { ...filtered, owner: { ...filtered.owner, displayName } };
}

async function readProfile(
  deps: MatchSources,
  reader: Reader,
  id: string,
  view: "none" | "about" | "full",
): Promise<PersonProfile | null> {
  const before = await snapshot(deps, reader, [id]);
  const original = before?.people.get(id);
  if (!before || !original) return null;
  const input = { ...reader, user_id: id, pub_no: original.publication };
  const { cards } = await deps.identity.cards({ ids: [id] });
  const user = cards.find((card) => card.id === id && card.status === "active");
  if (!user) return null;
  const page = view === "none" ? null : (await deps.profiles.matchPage(input)).page;
  if (view !== "none" && !publishedForEvent(page, reader.event_id, original.publication))
    return null;
  const after = await recheck(deps, reader, before);
  const current = after && unchanged(before, after, id);
  if (!current || (page && !stillVisible(original, current))) return null;
  const brief = summary(user, current);
  if (!page) return brief;
  const visible = visiblePage(page, reader, view === "full");
  return {
    ...brief,
    name: visible.owner.displayName,
    page: visible,
  };
}

function reader(eventId: string, viewerId: string): Reader {
  return { event_id: eventId.toLowerCase(), viewer_id: viewerId.toLowerCase() };
}

// 内部客户端按契约限时并重试只读调用。错误或校验失败不应把事实正文带入日志。
async function checked<T>(call: () => Promise<T>) {
  try {
    return await call();
  } catch {
    throw new AppError("unavailable", "暂时无法核对本场画像权限，请稍后重试");
  }
}

export function createMatchData(sources: MatchSources): MatchData {
  const card: MatchData["card"] = (event, viewer, id) =>
    checked(
      async () => (await cardsFor(sources, reader(event, viewer), id.toLowerCase()))[0] ?? null,
    );
  return {
    members: (event, viewer) => checked(() => cardsFor(sources, reader(event, viewer))),
    card,
    ownCard: (event, viewer) => card(event, viewer, viewer),
    profile: (event, viewer, id, view = "full") =>
      checked(() => readProfile(sources, reader(event, viewer), id.toLowerCase(), view)),
    pool: (event_id, scope) =>
      checked(async () => (await sources.activities.pool({ event_id, scope })).ids),
  };
}
