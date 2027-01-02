import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import {
  ProfileData,
  type EventAccessFlags,
  type ActivityCard,
  type ProfileCandidate,
} from "@jiaoji/schema";
import { vi } from "vitest";
import type { DiscoverySources } from "../../src/discovery/access";
import { createDiscovery } from "../../src/discovery";
import type { RefreshResult } from "../../src/refresh";
import { createJournal } from "../../src/journal";
import type { ExposureQuery } from "../../src/exposure/shared";
import { happening, scenes } from "./match-context";
import { pairInput } from "./evidence-input";
import { mutualPairs } from "./mutual-pairs";

function fictionalTeam() {
  const board = randomUUID();
  const team = {
    kind: "team" as const,
    activity_id: board,
    target_id: randomUUID(),
    source_version: "1",
    title: "巷口地图",
    recruiting: "需要定位同伴",
    gaps: ["室内定位"],
    remaining: 2,
    actions: ["view" as const],
  };
  return team;
}

export function situation() {
  const { viewer, candidate, eventId } = pairInput(mutualPairs[0]!);
  const me = viewer.profile!;
  const other = candidate.profile!;
  const members = [me, other].map(({ user_id: id }) => ({
    id,
    admission_id: randomUUID(),
    role: "member",
  }));
  const event = { ...happening(scenes[1]!), id: eventId };
  const team = fictionalTeam();
  const people: ProfileCandidate[] = [me, other];
  const items: ActivityCard[] = [team];
  const at = new Date("2027-02-03T14:00:00Z");
  return {
    event,
    eventId,
    members,
    at,
    team,
    items,
    people,
    me,
    other,
    actor: me.user_id,
    target: other.user_id,
    entrances: undefined as EventAccessFlags | undefined,
    published: true,
    consented: true,
    ended: false,
    needs: new Map([
      [me.user_id, viewer.needs!],
      [other.user_id, candidate.needs!],
    ]),
  };
}

export type Situation = ReturnType<typeof situation>;

function publishedProfiles(s: Situation) {
  const identity = {
    cards: vi.fn(async ({ ids }: { ids: string[] }) => ({
      cards: s.members
        .filter((m) => ids.includes(m.id))
        .map(({ id }) => ({
          id,
          status: "active",
          displayName: id === s.actor ? "林禾" : "乔木",
          handle: "qiaomu",
          avatarUpdatedAt: null,
        })),
    })),
  };
  const matchEvidence = vi.fn(async ({ ids }: { ids: string[] }) => ({
    viewer_published: s.published,
    viewer_consented: s.consented,
    viewer_pub_no: s.me.pub_no,
    people: s.people.filter(
      (p) => ids.includes(p.user_id) && (p.user_id !== s.actor || s.consented),
    ),
  }));
  return { identity, matchEvidence };
}

function matchPage({ pub_no }: { pub_no: number }) {
  return Promise.resolve({
    page: ProfileData.parse({
      schemaVersion: 2,
      owner: { displayName: "乔木" },
      layout: { template: "manual", blocks: [] },
      facts: [],
      meta: { publishedNo: pub_no, view: "event" },
    }),
  });
}
function remote(s: Situation) {
  const context = vi.fn(async () => ({ context: s.event }));
  const gates = vi.fn(async () => ({
    events: [
      {
        id: s.eventId,
        status: "published",
        ...(s.entrances ? { entrances: s.entrances } : {}),
        people_visibility: "members",
        ends_at: s.ended ? s.at.toISOString() : null,
      },
    ],
  }));
  const { identity, matchEvidence } = publishedProfiles(s);
  return {
    signups: { roster: vi.fn(async () => ({ members: s.members })) },
    activities: activitySources(s),
    events: { context, gates },
    identity,
    profiles: {
      matchEvidence,
      matchPage,
      publishedUserIds: vi.fn(async ({ ids }: { ids: string[] }) => ({
        ids: ids.filter((id) => id !== s.actor || s.published),
        public_ids: [] as string[],
      })),
    },
  };
}

function activitySources(s: Situation) {
  return {
    publicationTargets: vi.fn(async () => ({
      targets: s.members
        .filter((row) => row.id === s.actor)
        .map(({ id, admission_id }) => ({ user_id: id, admission_id: String(admission_id) })),
    })),
    cards: vi.fn(async () => ({
      event_id: s.eventId,
      as_of: s.at.toISOString(),
      items: s.items,
    })),
    teamContext: vi.fn(async () => ({
      event_id: s.eventId,
      as_of: s.at.toISOString(),
      team: s.team,
    })),
  };
}

export function sample(db: Db, s = situation()) {
  const sources = remote(s);
  const clock = () => s.at;
  const journal = createJournal(db, clock);
  const claim = vi.fn(async (q: ExposureQuery) => ({
    ids: q.candidates.map((c) => c.userId).slice(0, q.limit),
    unavailable: false,
  }));
  const evidence = vi.fn(async () => s.needs);
  const cache = { read: vi.fn(async (): Promise<RefreshResult | null> => null) };
  const policy = {
    sources: sources as unknown as DiscoverySources,
    journal,
    clock,
    claim,
    needs: { evidence },
    cache,
  };
  const service = createDiscovery(policy);
  const discover = () => service.discover(s.actor, s.eventId, {});
  const team = () => service.team(s.actor, s.eventId, s.team.activity_id, s.team.target_id, {});
  return { ...s, s, policy, service, journal, claim, evidence, cache, discover, team, sources };
}
